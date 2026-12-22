// bsg-slicer: a small command-line driver over the source fork's slicing library.
//
// The desktop app runs this program and reads one JSON object from the last line
// of its standard output, the same way it talks to bsg-engine. Progress goes to
// standard error as one JSON object per line, so standard output stays clean.
//
//   bsg-slicer version
//   bsg-slicer profiles --resources <dir> [--vendor BBL] [--printer <preset>]
//   bsg-slicer slice <model> --out <file.gcode> --resources <dir> --printer <preset>
//              [--process <preset>] [--filament <preset>]... [--set-json key=json]... [--set key=value]...
//              [--vendor BBL] [--data-dir <dir>] [--plate-name <name>]
//              [--plate-settings <json>] [--startup-mode <mode>]
//              [--export-3mf <path>]   also write the print file Bambu Studio sends (.gcode.3mf)
//   bsg-slicer flush --resources <dir> --printer <preset> [--filament <preset>]... [--set key=value]...
//              the purge table for each nozzle, as a slice with these settings would use it
//
// It links only the slicing library (libslic3r) of the fork, never its interface.

#include <algorithm>
#include <cstdio>
#include <memory>
#include <cstdlib>
#include <exception>
#include <functional>
#include <cmath>
#include <iostream>
#include <map>
#include <set>
#include <string>
#include <vector>

#include <boost/filesystem.hpp>
#include <boost/nowide/args.hpp>
#include <boost/nowide/fstream.hpp>
#include <boost/nowide/iostream.hpp>

#include "nlohmann/json.hpp"

#include "libslic3r/libslic3r.h"
#include "libslic3r_version.h"
#include "libslic3r/Utils.hpp"
#include "libslic3r/Config.hpp"
#include "libslic3r/PrintConfig.hpp"
#include "libslic3r/Preset.hpp"
#include "libslic3r/PresetBundle.hpp"
#include "libslic3r/Model.hpp"
#include "libslic3r/ModelArrange.hpp"
#include "libslic3r/Arrange.hpp"
#include "libslic3r/Print.hpp"
#include "libslic3r/GCode/GCodeProcessor.hpp"
#include "libslic3r/Format/bbs_3mf.hpp"
#include "libslic3r/FlushVolCalc.hpp"

// The library's purge estimate calls this colour helper, which the fork keeps beside its
// interface code; the same function here, so the command line needs no interface library.
void RGB2HSV(float r, float g, float b, float *h, float *s, float *v)
{
    const float cmax = std::max(std::max(r, g), b);
    const float cmin = std::min(std::min(r, g), b);
    const float delta = cmax - cmin;
    if (std::abs(delta) < 0.001f)
        *h = 0.f;
    else if (cmax == r)
        *h = 60.f * std::fmod((g - b) / delta, 6.f);
    else if (cmax == g)
        *h = 60.f * ((b - r) / delta + 2);
    else
        *h = 60.f * ((r - g) / delta + 4);
    *s = std::abs(cmax) < 0.001f ? 0.f : delta / cmax;
    *v = cmax;
}
#include "plate.hpp"
#include "startup.hpp"
#include "thumbnail.hpp"

#ifndef BSG_FORK_COMMIT
#define BSG_FORK_COMMIT "unknown"
#endif

using json = nlohmann::json;
namespace fs = boost::filesystem;
using namespace Slic3r;

namespace {

// One JSON object on one line of standard output. Pure ASCII, so the console
// code page on Windows cannot damage it.
int emit(const json &j)
{
    boost::nowide::cout << j.dump(-1, ' ', true, json::error_handler_t::replace) << std::endl;
    return j.value("ok", false) ? 0 : 1;
}

int fail(const std::string &message, const std::string &code = "error")
{
    return emit({{"ok", false}, {"code", code}, {"error", message}});
}

void progress(int percent, const std::string &text)
{
    json j = {{"percent", percent}, {"text", text}};
    boost::nowide::cerr << j.dump(-1, ' ', true, json::error_handler_t::replace) << std::endl;
}

struct Args
{
    std::string command;
    std::vector<std::string> positional;
    std::map<std::string, std::vector<std::string>> options;

    bool has(const std::string &key) const { return options.count(key) != 0; }
    std::string get(const std::string &key, const std::string &fallback = "") const
    {
        auto it = options.find(key);
        return it == options.end() || it->second.empty() ? fallback : it->second.back();
    }
    std::vector<std::string> all(const std::string &key) const
    {
        auto it = options.find(key);
        return it == options.end() ? std::vector<std::string>{} : it->second;
    }
};

// "--args-file <file>" in place of a command line: the file holds one argument
// per line in UTF-8, the command first. A program that starts the slicer on
// another machine can then keep its own command line to fixed, safe words and
// put names with spaces or quotes in the file. Empty lines are skipped.
bool read_args_file(const std::string &path, std::vector<std::string> &out, std::string &error)
{
    boost::nowide::ifstream in(path, std::ios::binary);
    if (!in) {
        error = "cannot read the arguments file " + path;
        return false;
    }
    std::string line;
    bool first = true;
    while (std::getline(in, line)) {
        if (first && line.compare(0, 3, "\xEF\xBB\xBF") == 0)
            line.erase(0, 3);
        first = false;
        if (!line.empty() && line.back() == '\r')
            line.pop_back();
        if (line.empty())
            continue;
        if (line.find('\0') != std::string::npos) {
            error = "the arguments file holds a zero byte";
            return false;
        }
        out.push_back(line);
        if (out.size() > 4096) {
            error = "the arguments file holds too many lines";
            return false;
        }
    }
    return true;
}

bool parse_args(const std::vector<std::string> &argv, Args &out, std::string &error)
{
    if (argv.empty()) {
        error = "no command given";
        return false;
    }
    out.command = argv[0];
    for (size_t i = 1; i < argv.size(); ++i) {
        const std::string &a = argv[i];
        if (a.size() > 2 && a.compare(0, 2, "--") == 0) {
            if (i + 1 >= argv.size()) {
                error = "option " + a + " needs a value";
                return false;
            }
            out.options[a.substr(2)].push_back(argv[++i]);
        } else {
            out.positional.push_back(a);
        }
    }
    return true;
}

// Point the library at the fork's resources folder (profiles, shapes, images).
bool setup_dirs(const Args &args, std::string &error)
{
    const std::string resources = args.get("resources");
    if (resources.empty()) {
        error = "--resources <dir> is required (the folder that holds profiles/)";
        return false;
    }
    fs::path res(resources);
    if (!fs::is_directory(res / "profiles")) {
        error = "no profiles folder inside " + resources;
        return false;
    }
    set_resources_dir(res.string());
    set_var_dir((res / "images").string());
    set_local_dir((res / "i18n").string());
    set_sys_shapes_dir((res / "shapes").string());

    fs::path data = args.has("data-dir") ? fs::path(args.get("data-dir")) : fs::temp_directory_path() / "bsg-slicer";
    boost::system::error_code ec;
    fs::create_directories(data, ec);
    set_data_dir(data.string());
    fs::path tmp = data / "tmp";
    fs::create_directories(tmp, ec);
    set_temporary_dir(tmp.string());
    return true;
}

void load_vendor(PresetBundle &bundle, const std::string &vendor)
{
    const std::string dir = (fs::path(resources_dir()) / "profiles").string();
    bundle.load_vendor_configs_from_json(dir, vendor, PresetBundle::LoadSystem, ForwardCompatibilitySubstitutionRule::EnableSilent);
}

bool is_listed(const Preset &p)
{
    return !p.is_default && p.is_system && p.is_visible;
}

std::string first_string(const DynamicPrintConfig &config, const std::string &key)
{
    if (const auto *opt = config.option<ConfigOptionString>(key))
        return opt->value;
    if (const auto *opts = config.option<ConfigOptionStrings>(key))
        return opts->values.empty() ? std::string() : opts->values.front();
    return {};
}

json printer_json(const Preset &p)
{
    json j = {{"name", p.name}};
    j["model"] = first_string(p.config, "printer_model");
    j["variant"] = first_string(p.config, "printer_variant");
    if (const auto *nozzle = p.config.option<ConfigOptionFloatsNullable>("nozzle_diameter"))
        if (!nozzle->values.empty())
            j["nozzle"] = nozzle->values.front();
    j["default_process"] = first_string(p.config, "default_print_profile");
    if (const auto *filaments = p.config.option<ConfigOptionStrings>("default_filament_profile"))
        j["default_filaments"] = filaments->values;
    return j;
}

json process_json(const Preset &p)
{
    json j = {{"name", p.name}};
    if (const auto *lh = p.config.option<ConfigOptionFloat>("layer_height"))
        j["layer_height"] = lh->value;
    return j;
}

json filament_json(const Preset &p)
{
    json j = {{"name", p.name}};
    j["type"] = first_string(p.config, "filament_type");
    j["vendor"] = first_string(p.config, "filament_vendor");
    return j;
}

// A new project holds one nozzle's flush table. Give every nozzle of the
// selected printer its own copy before the filament count changes: the
// library's resize reads one table per nozzle and would read past the end.
void size_flush_tables(PresetBundle &bundle)
{
    auto *matrix = bundle.project_config.option<ConfigOptionFloats>("flush_volumes_matrix");
    auto *multiplier = bundle.project_config.option<ConfigOptionFloats>("flush_multiplier");
    if (matrix == nullptr || multiplier == nullptr)
        return;
    const size_t nozzles = std::max<size_t>(1, (size_t) bundle.get_printer_extruder_count());
    const size_t before = std::max<size_t>(1, multiplier->values.size());
    if (nozzles == before)
        return;
    const size_t one_table = matrix->values.size() / before;
    const std::vector<double> first(matrix->values.begin(), matrix->values.begin() + one_table);
    std::vector<double> all;
    all.reserve(one_table * nozzles);
    for (size_t i = 0; i < nozzles; ++i)
        all.insert(all.end(), first.begin(), first.end());
    matrix->values = all;
    multiplier->values.resize(nozzles, 1.0);
    if (auto *fast = bundle.project_config.option<ConfigOptionFloats>("flush_multiplier_fast"))
        fast->values.resize(nozzles, 1.2);
}

// The extra Ink each change pushes out beyond the colour estimate, one value for every Ink
// on one nozzle: the nozzle's volume, less what a long retraction on cut keeps back.
// The same arithmetic as Bambu Studio's get_min_flush_volumes (Plater.cpp).
std::vector<int> min_flush_volumes(const DynamicPrintConfig &config, size_t nozzle_id)
{
    std::vector<int> out;
    const auto *nozzle_volume_opt = config.option<ConfigOptionFloatsNullable>("nozzle_volume");
    const int nozzle_volume_val = nozzle_volume_opt ? (int) nozzle_volume_opt->get_at(nozzle_id) : 0;
    const auto *level_opt = config.option<ConfigOptionInt>("enable_long_retraction_when_cut");
    const int machine_enabled_level = level_opt ? level_opt->value : 0;
    bool machine_activated = false;
    if (const auto *opt = config.option<ConfigOptionBoolsNullable>("long_retractions_when_cut"))
        machine_activated = nozzle_id < opt->values.size() && opt->values[nozzle_id] == 1;
    const auto *diameters = config.option<ConfigOptionFloats>("filament_diameter");
    const size_t count = diameters ? diameters->values.size() : 0;
    std::vector<double> filament_cut(count, 18.0), printer_cut(count, 18.0);
    std::vector<unsigned char> filament_long(count, 0);
    if (const auto *opt = config.option<ConfigOptionFloatsNullable>("filament_retraction_distances_when_cut"))
        filament_cut = opt->values;
    if (const auto *opt = config.option<ConfigOptionFloatsNullable>("retraction_distances_when_cut"))
        printer_cut = opt->values;
    if (const auto *opt = config.option<ConfigOptionBoolsNullable>("filament_long_retractions_when_cut"))
        filament_long = opt->values;
    auto value_or = [](const auto &values, size_t i, auto fallback) { return i < values.size() ? values[i] : fallback; };
    const double printer_retract = value_or(printer_cut, nozzle_id, 18.0);
    for (size_t idx = 0; idx < count; ++idx) {
        int extra = nozzle_volume_val;
        int retract = machine_enabled_level && machine_activated ? (int) printer_retract : 0;
        const unsigned char activated = value_or(filament_long, idx, (unsigned char) 0);
        const double filament_retract = value_or(filament_cut, idx, 18.0);
        if (activated == 0)
            retract = 0;
        else if (activated == 1 && machine_enabled_level == LongRectrationLevel::EnableFilament)
            retract = std::isnan(filament_retract) ? (int) printer_retract : (int) filament_retract;
        const double d = diameters->values[idx];
        extra -= (int) (PI * d * d / 4 * retract);
        out.push_back(extra);
    }
    return out;
}

bool parse_rgba(const std::string &text, unsigned char *rgba)
{
    rgba[0] = rgba[1] = rgba[2] = 0;
    rgba[3] = 255;
    if ((text.size() != 7 && text.size() != 9) || text.front() != '#')
        return false;
    auto digit = [](char c) {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    };
    for (size_t i = 0; i < text.size() / 2; ++i) {
        const int a = digit(text[1 + 2 * i]), b = digit(text[2 + 2 * i]);
        if (a < 0 || b < 0)
            return false;
        rgba[i] = (unsigned char) (a * 16 + b);
    }
    return true;
}

// Bambu Studio works out how much Ink each change purges from the two colours, whenever a
// colour or an Ink changes (Sidebar::auto_calc_flushing_volumes, and the command line in
// BambuStudio.cpp). Without it every change purged the preset's fixed amount. One table per
// nozzle, Ink to the same Ink is 0, a change to a support Ink and from one have their own
// amounts, and a pair with measured purge data uses that.
void auto_flush_volumes(DynamicPrintConfig &config, int nozzles, int filaments)
{
    const auto *colours = config.option<ConfigOptionStrings>("filament_colour");
    if (colours == nullptr || filaments < 2)
        return;
    auto *matrix_opt = config.option<ConfigOptionFloats>("flush_volumes_matrix", true);
    std::vector<double> &matrix = matrix_opt->values;
    matrix.assign((size_t) filaments * filaments * nozzles, 0.);
    config.option<ConfigOptionFloats>("flush_multiplier", true)->values.resize(nozzles, 1.);
    const auto *support = config.option<ConfigOptionBools>("filament_is_support");
    const auto *ids = config.option<ConfigOptionStrings>("filament_ids");
    auto id_of = [&](int i) { return ids && i < (int) ids->values.size() ? ids->values[i] : std::string(); };
    auto is_support = [&](int i) { return support && i < (int) support->values.size() && support->values[i]; };
    const auto *dataset = config.option<ConfigOptionIntsNullable>("nozzle_flush_dataset");
    for (int nozzle = 0; nozzle < nozzles; ++nozzle) {
        const int data = dataset && nozzle < (int) dataset->values.size() && dataset->values[nozzle] != ConfigOptionIntsNullable::nil_value()
            ? dataset->values[nozzle] : 0;
        const std::vector<int> extra = min_flush_volumes(config, (size_t) nozzle);
        std::vector<double> one((size_t) filaments * filaments, 0.);
        for (int from = 0; from < filaments; ++from) {
            unsigned char a[4];
            parse_rgba(from < (int) colours->values.size() ? colours->values[from] : std::string(), a);
            for (int to = 0; to < filaments; ++to) {
                if (from == to)
                    continue;
                int volume = 0;
                if (is_support(to)) {
                    volume = g_flush_volume_to_support;
                } else {
                    unsigned char b[4];
                    parse_rgba(to < (int) colours->values.size() ? colours->values[to] : std::string(), b);
                    FlushVolCalculator calc(from < (int) extra.size() ? extra[from] : 0, g_max_flush_volume, data);
                    volume = calc.calc_flush_vol(id_of(from), id_of(to), a[3], a[0], a[1], a[2], b[3], b[0], b[1], b[2]);
                    if (is_support(from))
                        volume = std::max(g_min_flush_volume_from_support, volume);
                }
                one[(size_t) from * filaments + to] = volume;
            }
        }
        set_flush_volumes_matrix(matrix, one, (size_t) nozzle, (size_t) nozzles);
    }
}

// The wanted preset when it fits the selected printer, else the first one that does.
std::string pick_default(PresetCollection &collection, const std::string &wanted)
{
    if (!wanted.empty()) {
        const Preset *preset = collection.find_preset(wanted, false);
        if (preset != nullptr && !preset->is_default && preset->is_compatible)
            return preset->name;
    }
    for (const Preset &p : collection.get_presets())
        if (is_listed(p) && p.is_compatible)
            return p.name;
    return {};
}

bool select_printer(PresetBundle &bundle, const std::string &name, std::string &error)
{
    const Preset *preset = bundle.printers.find_preset(name, false);
    if (preset == nullptr || preset->is_default) {
        error = "unknown printer preset: " + name;
        return false;
    }
    bundle.printers.select_preset_by_name(name, true);
    bundle.update_compatible(PresetSelectCompatibleType::Always, PresetSelectCompatibleType::Always);

    // Start from the process and filament the printer profile names as its own
    // defaults, the way the fork's interface does.
    const DynamicPrintConfig &printer = bundle.printers.get_edited_preset().config;
    const std::string process = pick_default(bundle.prints, first_string(printer, "default_print_profile"));
    if (!process.empty())
        bundle.prints.select_preset_by_name(process, true);
    const std::string filament = pick_default(bundle.filaments, first_string(printer, "default_filament_profile"));
    if (!filament.empty())
        bundle.filaments.select_preset_by_name(filament, true);
    return true;
}

int cmd_version()
{
    return emit({{"ok", true},
                 {"name", "bsg-slicer"},
                 {"engine", "libslic3r"},
                 {"engine_version", SLIC3R_VERSION},
                 {"fork_commit", BSG_FORK_COMMIT},
                 {"mode", "full"},
                 {"plate_protocol", 1},
                 {"plate_paint", 1},
                 {"plate_object_settings", 1},
                 {"plate_chamber_first", 1},
                 {"project_settings", 1}});
}

std::vector<std::string> supported_bed_types(const Preset &printer)
{
    const auto *definition = print_config_def.get("curr_bed_type");
    const auto *model = PresetUtils::system_printer_model(printer);
    std::vector<std::string> supported;
    for (size_t i = 0; i < definition->enum_values.size(); ++i) {
        if (!model || std::find(model->not_support_bed_types.begin(), model->not_support_bed_types.end(),
                                definition->enum_labels[i]) == model->not_support_bed_types.end())
            supported.push_back(definition->enum_values[i]);
    }
    return supported;
}

int cmd_profiles(const Args &args)
{
    std::string error;
    if (!setup_dirs(args, error))
        return fail(error, "bad-arguments");

    const std::string vendor = args.get("vendor", "BBL");
    PresetBundle bundle;
    load_vendor(bundle, vendor);

    json out = {{"ok", true}, {"vendor", vendor}};
    json printers = json::array();
    for (const Preset &p : bundle.printers.get_presets())
        if (is_listed(p))
            printers.push_back(printer_json(p));
    out["printers"] = printers;

    // Process and filament presets only mean something for one printer, so they
    // are listed once a printer is named.
    if (args.has("printer")) {
        if (!select_printer(bundle, args.get("printer"), error))
            return fail(error, "unknown-preset");
        out["printer"] = bundle.printers.get_edited_preset().name;
        out["bed_types"] = supported_bed_types(bundle.printers.get_edited_preset());
        out["tool_count"] = std::max(1, bundle.get_printer_extruder_count());
        out["startup_modes"] = bsg_startup::modes(bundle.printers.get_edited_preset().name,
                                                   bundle.printers.get_edited_preset().config);
        json processes = json::array();
        for (const Preset &p : bundle.prints.get_presets())
            if (is_listed(p) && p.is_compatible)
                processes.push_back(process_json(p));
        json filaments = json::array();
        for (const Preset &p : bundle.filaments.get_presets())
            if (is_listed(p) && p.is_compatible)
                filaments.push_back(filament_json(p));
        out["processes"] = processes;
        out["filaments"] = filaments;
        out["default_process"] = bundle.prints.get_edited_preset().name;
        out["default_filament"] = bundle.filaments.get_edited_preset().name;
    }
    return emit(out);
}

// Put the objects on the middle of the bed: one object is centred, several are
// arranged with the library's own arranger.
void place_on_bed(Model &model, const DynamicPrintConfig &config)
{
    Pointfs area;
    if (const auto *opt = config.option<ConfigOptionPoints>("printable_area"))
        area = opt->values;
    BoundingBoxf bed;
    for (const Vec2d &pt : area)
        bed.merge(pt);
    if (!bed.defined)
        bed = BoundingBoxf(Vec2d(0, 0), Vec2d(256, 256));

    for (ModelObject *object : model.objects)
        object->ensure_on_bed();

    size_t instances = 0;
    for (const ModelObject *object : model.objects)
        instances += object->instances.size();

    if (instances > 1) {
        BoundingBox scaled_bed(Point(scaled<coord_t>(bed.min.x()), scaled<coord_t>(bed.min.y())),
                               Point(scaled<coord_t>(bed.max.x()), scaled<coord_t>(bed.max.y())));
        arrangement::ArrangeParams params(scaled<coord_t>(6.0));
        params.allow_rotations = false;
        try {
            arrange_objects(model, scaled_bed, params);
            return;
        } catch (const std::exception &) {
            // Fall through to centring the whole group.
        }
    }
    model.center_instances_around_point(bed.center());
}

// flush_only: the purge tables these presets and settings give, without a model or a slice,
// so Prepare can show them before slicing (bsg-slicer flush).
int cmd_slice(const Args &args, bool flush_only = false)
{
    std::string error;
    if (args.positional.empty() && !flush_only)
        return fail("slice needs a model file", "bad-arguments");
    const std::string model_path = flush_only ? std::string() : args.positional.front();
    const std::string out_path = args.get("out");
    if (out_path.empty() && !flush_only)
        return fail("slice needs --out <file.gcode>", "bad-arguments");
    if (!args.has("printer"))
        return fail("slice needs --printer <preset>", "bad-arguments");
    if (!flush_only && !fs::exists(model_path))
        return fail("model file not found: " + model_path, "no-model");
    if (!setup_dirs(args, error))
        return fail(error, "bad-arguments");

    progress(1, "Loading profiles");
    const std::string vendor = args.get("vendor", "BBL");
    PresetBundle bundle;
    load_vendor(bundle, vendor);

    if (!select_printer(bundle, args.get("printer"), error))
        return fail(error, "unknown-preset");

    if (args.has("process")) {
        const std::string name = args.get("process");
        const Preset *preset = bundle.prints.find_preset(name, false);
        if (preset == nullptr || preset->is_default)
            return fail("unknown process preset: " + name, "unknown-preset");
        if (!preset->is_compatible)
            return fail("process preset \"" + name + "\" does not fit printer \"" + bundle.printers.get_edited_preset().name + "\"", "incompatible-preset");
        bundle.prints.select_preset_by_name(name, true);
    }

    std::vector<std::string> filament_names = args.all("filament");
    if (filament_names.empty())
        filament_names.push_back(bundle.filaments.get_edited_preset().name);
    if (filament_names.size() > 32)
        return fail("the full slicer supports up to 32 Ink slots", "bad-arguments");
    for (const std::string &name : filament_names) {
        const Preset *preset = bundle.filaments.find_preset(name, false);
        if (preset == nullptr || preset->is_default)
            return fail("unknown filament preset: " + name, "unknown-preset");
        if (!preset->is_compatible)
            return fail("filament preset \"" + name + "\" does not fit printer \"" + bundle.printers.get_edited_preset().name + "\"", "incompatible-preset");
    }
    bundle.filaments.select_preset_by_name(filament_names.front(), true);
    size_flush_tables(bundle);
    bundle.set_num_filaments((unsigned int) filament_names.size());
    for (size_t i = 0; i < filament_names.size(); ++i)
        bundle.set_filament_preset(i, filament_names[i]);

    json plate_settings;
    if (args.has("plate-settings")) {
        try {
            const std::string input = args.get("plate-settings");
            if (input.size() > 12000)
                return fail("plate settings are too large", "bad-plate-settings");
            plate_settings = json::parse(input);
            if (!plate_settings.is_object())
                return fail("plate settings must be an object", "bad-plate-settings");
        } catch (const std::exception &e) {
            return fail(e.what(), "bad-plate-settings");
        }
    }

    const int tool_count = std::max(1, bundle.get_printer_extruder_count());
    // Resolve the selected printer's offline nozzle defaults through the same inventory as
    // Prepare, as Bambu Studio does whenever a printer preset is picked (Tab, Plater). Without
    // it the bundle's fallback has a single 0.4 mm nozzle, so Auto Ink grouping on a two-nozzle
    // printer with another nozzle size found no nozzle at all ("No valid nozzle found").
    // This config describes the chosen preset, never the connected printer's hardware.
    bundle.nozzle_inventory.select_printer(bundle.printers);
    DynamicPrintConfig config = bundle.full_config();
    ConfigSubstitutionContext substitutions(ForwardCompatibilitySubstitutionRule::Disable);
    // full_config() cuts every per-variant list down to one value per nozzle. Give the process
    // and printer lists back as the presets hold them (one value per nozzle variant): a project's own lists
    // then land on lists of the same shape, object settings are read by variant, and print.apply
    // cuts them down once, as Bambu Studio does. Cut twice, the second nozzle takes the wrong value.
    {
        auto restore = [&config](const DynamicPrintConfig &preset, std::set<std::string> keys, const std::string &id, const std::string &variant) {
            keys.insert(id);
            keys.insert(variant);
            for (const std::string &key : keys)
                if (const ConfigOption *option = preset.option(key))
                    config.set_key_value(key, option->clone());
        };
        const DynamicPrintConfig &process = bundle.prints.get_edited_preset().config;
        const DynamicPrintConfig &printer = bundle.printers.get_edited_preset().config;
        restore(process, print_options_with_variant, "print_extruder_id", "print_extruder_variant");
        restore(printer, printer_options_with_variant_1, "printer_extruder_id", "printer_extruder_variant");
        restore(printer, printer_options_with_variant_2, "printer_extruder_id", "printer_extruder_variant");
    }

    // The build plate the printer model ships with, as the fork's interface picks it.
    if (const VendorProfile::PrinterModel *pm = PresetUtils::system_printer_model(bundle.printers.get_edited_preset()))
        if (!pm->default_bed_type.empty()) {
            try {
                config.set_deserialize("curr_bed_type", pm->default_bed_type, substitutions);
            } catch (const std::exception &) {
                // keep the library's default plate
            }
        }

    // Settings a Bambu Studio project changed from its system presets, as JSON text: a string
    // for a single value, an array of strings for a list (one per Ink, per tool or per point).
    // Bambu Studio keeps these keys from the project and takes every other value from the
    // system presets as they ship now (PresetCollection::load_external_preset). A key this
    // library no longer knows is reported, not fatal, as Bambu Studio skips it too.
    std::vector<std::string> project_skipped;
    bool flush_given = false;  // a project or a person set the purge table by hand
    for (const std::string &pair : args.all("set-json")) {
        const size_t eq = pair.find('=');
        if (eq == std::string::npos || eq == 0)
            return fail("--set-json expects key=json, got: " + pair, "bad-arguments");
        const std::string key = pair.substr(0, eq);
        const ConfigOptionDef *def = print_config_def.get(key);
        if (key == "first_layer_print_sequence" || key == "other_layers_print_sequence" ||
            key == "other_layers_print_sequence_nums" || key == "express_print_mode" || def == nullptr) {
            project_skipped.push_back(key);
            continue;
        }
        try {
            const nlohmann::json value = nlohmann::json::parse(pair.substr(eq + 1));
            std::vector<std::string> items;
            if (value.is_string())
                items.push_back(value.get<std::string>());
            else if (value.is_array())
                for (const auto &item : value)
                    items.push_back(item.get<std::string>());
            else
                throw std::runtime_error("expected text or a list of text");
            if (key == "flush_volumes_matrix")
                flush_given = true;
            if (def->type == coString) {
                config.set_key_value(key, new ConfigOptionString(items.empty() ? std::string() : items.front()));
            } else if (def->type == coStrings) {
                config.set_key_value(key, new ConfigOptionStrings(items));
            } else {
                std::string joined;
                for (size_t i = 0; i < items.size(); ++i)
                    joined += (i ? "," : "") + items[i];
                config.set_deserialize(key, joined, substitutions);
            }
        } catch (const std::exception &e) {
            project_skipped.push_back(key);
        }
    }

    // Single settings on top of the presets, for example --set layer_height=0.16
    for (const std::string &pair : args.all("set")) {
        const size_t eq = pair.find('=');
        if (eq == std::string::npos || eq == 0)
            return fail("--set expects key=value, got: " + pair, "bad-arguments");
        const std::string key = pair.substr(0, eq);
        const std::string value = pair.substr(eq + 1);
        if (key == "first_layer_print_sequence" || key == "other_layers_print_sequence" ||
            key == "other_layers_print_sequence_nums" || key == "express_print_mode")
            return fail("use the typed plate or startup option for " + key, "bad-setting");
        if (print_config_def.get(key) == nullptr)
            return fail("unknown setting: " + key, "unknown-setting");
        try {
            config.set_deserialize(key, value, substitutions);
        } catch (const std::exception &e) {
            return fail("bad value for " + key + ": " + e.what(), "bad-setting");
        }
        if (key == "flush_volumes_matrix")
            flush_given = true;
    }
    if (!flush_given) {
        // The purge estimate reads the printer's lists by nozzle, so it works on a cut-down copy.
        DynamicPrintConfig by_nozzle = config;
        int extruders = 1;
        std::vector<std::vector<NozzleVolumeType>> volume_types;
        const bool different = by_nozzle.support_different_extruders(extruders);
        const int volume_type_count = by_nozzle.get_extruder_nozzle_volume_count(extruders, volume_types);
        if (extruders > 1 || different) {
            by_nozzle.update_values_to_printer_extruders(by_nozzle, extruders, volume_type_count, volume_types,
                printer_options_with_variant_2, "printer_extruder_id", "printer_extruder_variant", 2);
            by_nozzle.update_values_to_printer_extruders(by_nozzle, extruders, volume_type_count, volume_types,
                printer_options_with_variant_1, "printer_extruder_id", "printer_extruder_variant");
        }
        auto_flush_volumes(by_nozzle, tool_count, (int) filament_names.size());
        for (const char *key : {"flush_volumes_matrix", "flush_multiplier"})
            if (const ConfigOption *option = by_nozzle.option(key))
                config.set_key_value(key, option->clone());
    }
    if (flush_only) {
        json tables = json::array();
        const size_t n = filament_names.size();
        if (const auto *matrix = config.option<ConfigOptionFloats>("flush_volumes_matrix"))
            for (size_t t = 0; n > 0 && t + n * n <= matrix->values.size(); t += n * n)
                tables.push_back(std::vector<double>(matrix->values.begin() + t, matrix->values.begin() + t + n * n));
        json multipliers = json::array();
        if (const auto *m = config.option<ConfigOptionFloats>("flush_multiplier"))
            multipliers = m->values;
        return emit({{"ok", true}, {"printer", bundle.printers.get_edited_preset().name}, {"filaments", filament_names},
                     {"flush", {{"auto", !flush_given}, {"tables", tables}, {"multipliers", multipliers}}}});
    }

    const std::string printer_name = bundle.printers.get_edited_preset().name;
    const std::string startup_mode = args.get("startup-mode", "normal");
    const int filament_count = (int) filament_names.size();
    const std::string plate_name = args.get("plate-name");
    if (plate_name.size() > 800 || std::any_of(plate_name.begin(), plate_name.end(), [](unsigned char c) {
            return c < 32 || c == 127;
        }))
        return fail("invalid plate name", "bad-arguments");

    try {
        if (!plate_settings.is_null()) {
            if (plate_settings.contains("bedType")) {
                const auto beds = supported_bed_types(bundle.printers.get_edited_preset());
                const auto bed = plate_settings.at("bedType").get<std::string>();
                if (std::find(beds.begin(), beds.end(), bed) == beds.end())
                    return fail("the selected printer preset does not support this build plate", "bad-plate-settings");
            }
            bsg_plate::apply_settings(config, plate_settings, filament_count, tool_count);
        }
    } catch (const std::exception &e) {
        return fail(e.what(), "bad-plate-settings");
    }
    try {
        bsg_startup::apply(config, printer_name, startup_mode);
    } catch (const std::exception &e) {
        return fail(e.what(), "unsupported-startup-mode");
    }
    // After the startup mode, which checks the stock start G-code before changing it.
    const bool chamber_first_asked = plate_settings.is_object() && plate_settings.value("chamberFirst", false);
    const bool chamber_first = chamber_first_asked && bsg_startup::heat_chamber_first(config);

    progress(3, "Loading model");
    const bool positioned = fs::path(model_path).extension() == ".bsgp";
    Model model;
    // Objects whose support, seam or colour painting came with a positioned plate.
    size_t painted_objects = 0;
    // Settings a Bambu Studio project keeps on its objects, and the keys left out of them.
    bsg_plate::ObjectSettingsResult object_settings;
    try {
        if (positioned)
            model = bsg_plate::read_model(model_path, config, filament_count, &painted_objects, &object_settings);
        else {
            model = Model::read_from_file(model_path, nullptr, nullptr, LoadStrategy::LoadModel | LoadStrategy::AddDefaultInstances);
            model.add_default_instances();
            place_on_bed(model, config);
        }
    } catch (const std::exception &e) {
        return fail(std::string("could not read the model: ") + e.what(), "bad-model");
    }
    if (model.objects.empty())
        return fail("the model file holds no objects", "bad-model");
    config.normalize_fdm();

    const bool is_bbl = printer_name.compare(0, 9, "Bambu Lab") == 0;

    Print print;
    GCodeProcessorResult result;
    std::vector<std::string> warning_texts;
    try {
        print.set_status_callback([](const PrintBase::SlicingStatus &status) {
            if (status.percent >= 0)
                progress(std::min(99, 5 + status.percent * 94 / 100), status.text);
        });
        print.set_plate_index(0);
        // The library leaves the plate origin unset and expects its caller to
        // give one. Without this the origin is whatever the memory held, and
        // now and then every coordinate and the print time came out as nonsense.
        print.set_plate_origin(Vec3d(0.0, 0.0, 0.0));
        print.set_plate_name(plate_name);
        print.apply(model, config);
        if (positioned && plate_settings.contains("inkGrouping"))
            bsg_plate::validate_tool_areas(model, print, tool_count, false);

        std::vector<StringObjectException> warnings;
        StringObjectException err = print.validate(&warnings);
        for (const StringObjectException &w : warnings)
            if (!w.string.empty())
                warning_texts.push_back(w.string);
        if (!err.string.empty())
            return emit({{"ok", false}, {"code", "invalid-print"}, {"error", err.string}, {"setting", err.opt_key}, {"warnings", warning_texts}});

        print.set_BBL_Printer(is_bbl);
        Model::setExtruderParams(config, filament_count);
        // The speeds as cut down to one per nozzle.
        Model::setPrintSpeedTable(print.full_print_config(), print.config());

        print.process();
        if (positioned)
            bsg_plate::validate_tool_areas(model, print, tool_count, true);

        boost::system::error_code ec;
        fs::path out(out_path);
        if (out.has_parent_path())
            fs::create_directories(out.parent_path(), ec);
        // The plate as Bambu Studio pictures it, for the G-code's own preview and the print file.
        const std::vector<bsg_thumb::Tri> picture_tris = bsg_thumb::collect(model, config);
        const BoundingBoxf3 picture_plate = bsg_thumb::plate_box(config);
        ThumbnailsGeneratorCallback picture = [&](const ThumbnailsParams &params) {
            ThumbnailsList list;
            for (const Vec2d &size : params.sizes)
                list.push_back(bsg_thumb::render(picture_tris, picture_plate, (unsigned) size.x(), (unsigned) size.y(), bsg_thumb::View::Iso3, bsg_thumb::Shade::Lit));
            return list;
        };
        const std::string written = print.export_gcode(out_path, &result, picture);

        // Auto Ink grouping picks the extruder of each Ink while slicing
        // (Print::update_filament_maps_to_config). Bambu Studio keeps the picked map on the plate
        // (BackgroundSlicingProcess: set_filament_maps(get_filament_maps())), so the print file
        // and the hotend checks name the extruders the G-code really uses.
        const std::vector<int> used_maps = print.get_filament_maps();
        if (!used_maps.empty())
            config.option<ConfigOptionInts>("filament_map", true)->values = used_maps;
        for (const char *key : {"filament_volume_map", "filament_nozzle_map"})
            if (const ConfigOption *picked = print.config().option(key))
                if (config.has(key))
                    config.set_key_value(key, picked->clone());

        // What the slicer found while it worked, as Bambu Studio shows it after a slice: the
        // warnings of each step (Plater, UPDATE_PRINT_STEP_WARNINGS and the object steps), the
        // G-code checks (GCodeProcessorResult::warnings), crossing toolpaths and the printable
        // area checks.
        json step_warnings = json::array();
        std::set<std::string> seen_steps;
        auto take_step = [&](const PrintStateBase::StateWithWarnings &state) {
            for (const PrintStateBase::Warning &w : state.warnings)
                if (!w.message.empty() && seen_steps.insert(w.message).second)
                    step_warnings.push_back({{"text", w.message}, {"critical", w.level == PrintStateBase::WarningLevel::CRITICAL}});
        };
        for (int s = 0; s < (int) psCount; ++s)
            take_step(print.step_state_with_warnings(PrintStep(s)));
        for (const PrintObject *object : print.objects())
            for (int s = 0; s < (int) posCount; ++s)
                take_step(object->step_state_with_warnings(PrintObjectStep(s)));
        json slice_warnings = json::array();
        for (const auto &w : result.warnings)
            slice_warnings.push_back({{"msg", w.msg}, {"level", w.level}, {"error_code", w.error_code}, {"params", w.params}});
        json conflict = nullptr;
        if (result.conflict_result)
            conflict = {{"object1", result.conflict_result->_objName1}, {"object2", result.conflict_result->_objName2},
                        {"height", result.conflict_result->_height}, {"layer", result.conflict_result->layer}};
        json unprintable = json::array();
        for (int f : result.filament_printable_reuslt.conflict_filament)
            unprintable.push_back(f);
        // Which Inks on which nozzle left the nozzle's printable area or height
        // (GCodeCheckResult::print_area_error_infos and print_height_error_infos), as
        // GLCanvas3D names them in its MultiExtruderPrintableError and HeightOutside notes.
        auto check_infos = [](const std::map<int, std::vector<std::pair<int, int>>> &infos) {
            json out = json::array();
            for (const auto &[extruder, pairs] : infos) {
                std::set<int> inks;
                for (const auto &pair : pairs)
                    inks.insert(pair.first);
                out.push_back({{"extruder", extruder}, {"filaments", std::vector<int>(inks.begin(), inks.end())}});
            }
            return out;
        };
        const json check_area = check_infos(result.gcode_check_result.print_area_error_infos);
        const json check_height = check_infos(result.gcode_check_result.print_height_error_infos);

        // The plate notes Bambu Studio shows beside the 3D view whatever the slice says
        // (GLCanvas3D::reload_scene with the PartPlate checks): PLA beside PETG, brittle Inks,
        // several Inks with no prime tower, Inks that should not share a print, a TPU nozzle
        // with more than one Ink, high-temperature Inks without clumping detection, a mixed
        // Ink on a single nozzle, and flushing volumes set to 0. The same rules, on the config
        // this slice used and the Inks it really printed.
        // What the Ink changes purge: the table each nozzle used, and what was pushed out,
        // as Bambu Studio's slice summary shows it (flushed and prime tower, in grams).
        json flush_report = json::object();
        {
            const auto *matrix = config.option<ConfigOptionFloats>("flush_volumes_matrix");
            const auto *density = config.option<ConfigOptionFloats>("filament_density");
            auto grams = [&](const std::map<size_t, double> &volumes) {
                double g = 0;
                for (const auto &[f, mm3] : volumes)
                    g += mm3 * (density && f < density->values.size() ? density->values[f] : 1.24) / 1000.0;
                return g;
            };
            json tables = json::array();
            const size_t n = (size_t) filament_names.size();
            if (matrix && n > 0 && matrix->values.size() >= n * n)
                for (size_t t = 0; t + n * n <= matrix->values.size(); t += n * n)
                    tables.push_back(std::vector<double>(matrix->values.begin() + t, matrix->values.begin() + t + n * n));
            flush_report = {{"auto", !flush_given},
                            {"tables", tables},
                            {"changes", result.print_statistics.total_flush_filament_changes},
                            {"flushed_g", grams(result.print_statistics.flush_per_filament)},
                            {"tower_g", grams(result.print_statistics.wipe_tower_volumes_per_extruder)}};
        }

        json plate_checks = json::array();
        {
            std::vector<int> used;  // 0-based Inks
            for (unsigned int f : print.extruders()) used.push_back((int) f);
            std::sort(used.begin(), used.end());
            used.erase(std::unique(used.begin(), used.end()), used.end());
            const auto *types = config.option<ConfigOptionStrings>("filament_type");
            auto type_of = [&](int f) { return types && f >= 0 && f < (int) types->values.size() ? types->values[f] : std::string(); };
            auto bool_at = [&](const char *key, int f) {
                const auto *o = config.option<ConfigOptionBools>(key);
                return o && f >= 0 && f < (int) o->values.size() && o->values[f];
            };
            auto add = [&](const char *id, json params = json::object()) { plate_checks.push_back({{"id", id}, {"params", params}}); };

            if (first_string(config, "printer_model") != "Bambu Lab X2D") {
                bool pla = false, petg = false;
                for (int f : used) {
                    if (bool_at("filament_is_support", f)) continue;
                    pla = pla || type_of(f) == "PLA";
                    petg = petg || type_of(f) == "PETG";
                }
                if (pla && petg) add("mix-pla-petg");
            }
            for (int f : used)
                if (type_of(f) == "PPS-CF" || type_of(f) == "PPA-CF") { add("brittle", {{"type", type_of(f)}}); break; }

            const auto *tower = config.option<ConfigOptionBool>("enable_prime_tower");
            const auto *sequence = config.option<ConfigOptionEnum<PrintSequence>>("print_sequence");
            const bool by_object = sequence && sequence->value == PrintSequence::ByObject && model.objects.size() > 1;
            if (!by_object && used.size() > 1 && tower && !tower->value) add("no-prime-tower");

            std::set<std::string> used_types;
            for (int f : used) used_types.insert(type_of(f));
            if (used_types.count("PVA") && used_types.count("PETG")) add("mixture", {{"first", "PVA"}, {"second", "PETG"}});

            if (!is_single_ext_multi_nozzle(config)) {
                const auto *volume = config.option<ConfigOptionEnumsGeneric>("nozzle_volume_type");
                const auto *maps = config.option<ConfigOptionInts>("filament_map");
                std::map<int, int> per_type;
                for (int f : used) {
                    const int e = maps && f < (int) maps->values.size() ? maps->values[f] - 1 : 0;
                    if (volume && e >= 0 && e < (int) volume->values.size()) per_type[volume->values[e]]++;
                }
                for (NozzleVolumeType t : {nvtTPUHighFlow, nvtTPU285})
                    if (per_type[(int) t] > 1) { add("tpu-nozzle-many", {{"nozzle", ConfigOptionEnum<NozzleVolumeType>::get_enum_names()[t]}}); break; }
            }

            // DevPrinterConfigUtil::support_wrapping_detection reads the printer's own file.
            bool wraps = false;
            {
                const std::string type = bundle.printers.get_edited_preset().get_printer_type(&bundle);
                boost::nowide::ifstream in((fs::path(args.get("resources")) / "printers" / (type + ".json")).string());
                if (!type.empty() && in) {
                    const json printer = json::parse(in, nullptr, false);
                    std::function<bool(const json &)> find = [&](const json &j) {
                        if (j.is_object()) {
                            auto it = j.find("support_wrapping_detection");
                            if (it != j.end() && it->is_boolean()) return it->get<bool>();
                            for (const auto &item : j.items()) if (find(item.value())) return true;
                        }
                        return false;
                    };
                    wraps = find(printer);
                }
            }
            const auto *wrapping = config.option<ConfigOptionBool>("enable_wrapping_detection");
            if (wraps && !(wrapping && wrapping->value)) {
                std::set<std::string> hot;
                for (int f : used)
                    if (Print::get_filament_temp_type(type_of(f)) == FilamentTempType::HighTemp) hot.insert(type_of(f));
                if (!hot.empty()) add("high-temp-wrapping", {{"types", std::vector<std::string>(hot.begin(), hot.end())}});
            }

            const auto *diameters = config.option<ConfigOptionFloatsNullable>("nozzle_diameter");
            if (diameters && diameters->values.size() == 1 && !is_single_ext_multi_nozzle(config))
                for (int f : used)
                    if (bool_at("filament_is_mixed", f)) { add("mixed-single-nozzle"); break; }

            // GLCanvas3D::is_flushing_matrix_error
            const auto *matrix = config.option<ConfigOptionFloats>("flush_volumes_matrix");
            const auto *mode = config.option<ConfigOptionEnum<PrimeVolumeMode>>("prime_volume_mode");
            const auto *mult = mode ? config.option<ConfigOptionFloats>(mode->value == PrimeVolumeMode::pvmFast ? "flush_multiplier_fast" : "flush_multiplier") : nullptr;
            if (matrix && mult && !mult->values.empty() && !matrix->values.empty() && matrix->values.size() % mult->values.size() == 0) {
                bool zero = false;
                for (double m : mult->values) zero = zero || (m == 0 && matrix->values.size() >= mult->values.size() * 4);
                const int len = (int) (matrix->values.size() / mult->values.size());
                const int row = (int) std::sqrt((double) len);
                if (!zero && len > 0 && row > 0 && row * row == len)
                    for (size_t i = 0; i < matrix->values.size() && !zero; ++i) {
                        const int rel = (int) (i % len);
                        zero = rel / row != rel % row && matrix->values[i] == 0;
                    }
                if (zero) add("flush-zero");
            }
        }

        const PrintStatistics &stats = print.print_statistics();
        size_t layers = 0;
        for (const PrintObject *object : print.objects())
            layers = std::max(layers, object->layer_count());
        const auto &normal = result.print_statistics.modes[static_cast<size_t>(PrintEstimatedStatistics::ETimeMode::Normal)];

        // The print file Bambu Studio sends to a printer: the sliced plate with its slice info
        // (Inks, model, nozzles), written by the same library call and the same save options
        // (Plater::send_gcode: Silence | SkipModel | WithGcode | SkipAuxiliary). Newer printers
        // read the Inks from it and will not start a bare G-code wrapper.
        std::string package;
        const std::string package_path = args.get("export-3mf");
        if (!package_path.empty()) {
            auto plate = std::make_unique<PlateData>();
            plate->plate_index = 0;
            plate->plate_name = plate_name;
            plate->gcode_file = written;
            plate->is_sliced_valid = true;
            plate->gcode_prediction = std::to_string((int) normal.time);
            plate->toolpath_outside = result.toolpath_outside;
            plate->timelapse_warning_code = result.timelapse_warning_code;
            plate->is_label_object_enabled = result.label_object_enabled;
            plate->limit_filament_maps = result.limit_filament_maps;
            plate->layer_filaments = result.layer_filaments;
            plate->filament_change_sequence = result.filament_change_sequence;
            plate->nozzle_change_sequence = result.nozzle_change_sequence;
            plate->optimal_assignment = result.optimal_assignment;
            plate->pause_printing = result.pause_printing;
            if (stats.total_weight != 0.0) {
                char weight[32];
                std::snprintf(weight, sizeof(weight), "%.2f", stats.total_weight);
                plate->gcode_weight = weight;
            }
            plate->is_support_used = print.is_support_used();
            plate->support_material_on_wipe_tower = print.support_material_on_wipe_tower();
            if (const auto *maps = config.option<ConfigOptionInts>("filament_map"))
                plate->filament_maps = maps->values;
            for (size_t o = 0; o < model.objects.size(); ++o)
                for (size_t i = 0; i < model.objects[o]->instances.size(); ++i)
                    plate->objects_and_instances.emplace_back((int) o, (int) i);
            plate->parse_filament_info(&result);
            plate->printer_model_id = bundle.printers.get_edited_preset().get_printer_type(&bundle);
            if (const auto *nozzles = config.option<ConfigOptionFloatsNullable>("nozzle_diameter"))
                plate->nozzle_diameters = nozzles->serialize();
            const auto *colours = config.option<ConfigOptionStrings>("filament_colour");
            const auto *ids = config.option<ConfigOptionStrings>("filament_ids");
            for (auto &info : plate->slice_filaments_info) {
                std::string shown;
                info.type = config.get_filament_type(shown, info.id);
                info.filament_id = ids ? ids->get_at(info.id) : "";
                info.color = colours ? colours->get_at(info.id) : "#FFFFFF";
            }

            // The first layer of each object and of the prime tower, written as Metadata/plate_1.json
            // the way Bambu Studio writes it (Plater::priv::generate_first_layer_bbox). Printers read
            // it for the first layer check and to skip objects.
            PlateBBoxData bboxes;
            {
                BoundingBoxf bbox_all;
                bboxes.is_seq_print = print.config().print_sequence.value == PrintSequence::ByObject;
                bboxes.first_extruder = print.get_tool_ordering().first_extruder();
                bboxes.bed_type = bed_type_to_gcode_string(print.config().curr_bed_type.value);
                bboxes.first_layer_time = result.initial_layer_time;
                if (const auto *d = print.config().option<ConfigOptionFloatsNullable>("nozzle_diameter"))
                    if (bboxes.first_extruder >= 0 && (size_t) bboxes.first_extruder < d->values.size())
                        bboxes.nozzle_diameter = float(d->get_at(bboxes.first_extruder));
                for (PrintObject *object : print.objects_mutable()) {
                    BBoxData data;
                    const BoundingBoxf bb = unscaled(object->get_first_layer_bbox(data.area, data.layer_height, data.name));
                    bbox_all.merge(bb);
                    data.area *= float(SCALING_FACTOR * SCALING_FACTOR);
                    data.id = int(object->id().id);
                    data.bbox = {bb.min.x(), bb.min.y(), bb.max.x(), bb.max.y()};
                    bboxes.bbox_objs.emplace_back(data);
                }
                if (print.has_wipe_tower()) {
                    const auto corners = print.first_layer_wipe_tower_corners();
                    if (!corners.empty()) {
                        const BoundingBoxf bb = unscaled(BoundingBox(corners[0], corners[2]));
                        bbox_all.merge(bb);
                        BBoxData data;
                        data.name = "wipe_tower";
                        data.id = 1000;
                        data.area = 0.f;
                        data.layer_height = 0.f;
                        data.bbox = {bb.min.x(), bb.min.y(), bb.max.x(), bb.max.y()};
                        bboxes.bbox_objs.emplace_back(data);
                    }
                }
                bboxes.bbox_all = {bbox_all.min.x(), bbox_all.min.y(), bbox_all.max.x(), bbox_all.max.y()};
                for (const auto &info : plate->slice_filaments_info) {
                    bboxes.filament_ids.push_back(info.id);
                    bboxes.filament_colors.push_back(info.color);
                }
                if (bboxes.is_valid())
                    plate->pattern_bbox_file = "valid_pattern_bbox";
                plate->first_layer_time = std::to_string(result.initial_layer_time);
            }

            // Plater::export_3mf: plate_N and plate_no_light_N from the Iso_3 camera, top_N and pick_N
            // from above the plate, all 512 x 512.
            ThumbnailData shot = bsg_thumb::render(picture_tris, picture_plate, 512, 512, bsg_thumb::View::Iso3, bsg_thumb::Shade::Lit);
            ThumbnailData shot_flat = bsg_thumb::render(picture_tris, picture_plate, 512, 512, bsg_thumb::View::Iso3, bsg_thumb::Shade::Flat);
            ThumbnailData shot_top = bsg_thumb::render(picture_tris, picture_plate, 512, 512, bsg_thumb::View::TopPlate, bsg_thumb::Shade::Lit);
            ThumbnailData shot_pick = bsg_thumb::render(picture_tris, picture_plate, 512, 512, bsg_thumb::View::TopPlate, bsg_thumb::Shade::Pick);
            StoreParams store;
            store.thumbnail_data = {&shot};
            store.no_light_thumbnail_data = {&shot_flat};
            store.top_thumbnail_data = {&shot_top};
            store.pick_thumbnail_data = {&shot_pick};
            plate->thumbnail_file = "Metadata/plate_1.png";
            plate->no_light_thumbnail_file = "Metadata/plate_no_light_1.png";
            plate->top_file = "Metadata/top_1.png";
            plate->pick_file = "Metadata/pick_1.png";
            store.path = package_path.c_str();
            store.model = &model;
            store.plate_data_list = {plate.get()};
            store.export_plate_idx = 0;
            store.config = &config;
            store.id_bboxes = {&bboxes};
            store.strategy = SaveStrategy::Silence | SaveStrategy::SkipModel | SaveStrategy::WithGcode | SaveStrategy::SkipAuxiliary | SaveStrategy::Zip64;
            if (!store_bbs_3mf(store))
                return emit({{"ok", false}, {"code", "export-3mf-failed"}, {"error", "the sliced plate could not be written as a print file"}, {"warnings", warning_texts}});
            package = package_path;
        }

        progress(100, "Done");
        return emit({{"ok", true},
                     {"gcode", written},
                     {"package", package},
                     {"mode", "full"},
                     {"plate_protocol", 1},
                     {"plate_paint", 1},
                     {"painted_objects", painted_objects},
                     {"plate_object_settings", 1},
                     {"chamber_first", chamber_first},
                     {"chamber_first_asked", chamber_first_asked},
                     {"object_settings_applied", object_settings.applied},
                     {"object_settings_skipped", object_settings.skipped},
                     {"startup_mode", startup_mode},
                     {"plate_name", plate_name},
                     {"positioned_plate", positioned},
                     {"engine", "libslic3r"},
                     {"printer", printer_name},
                     {"process", bundle.prints.get_edited_preset().name},
                     {"filaments", filament_names},
                     {"layers", layers},
                     {"filament_mm", stats.total_used_filament},
                     {"filament_g", stats.total_weight},
                     {"estimated_seconds", normal.time},
                     {"prepare_seconds", normal.prepare_time},
                     {"estimated_time", stats.estimated_normal_print_time},
                     {"toolchanges", stats.total_toolchanges},
                     {"project_settings_skipped", project_skipped},
                     {"filament_maps", used_maps},
                     {"step_warnings", step_warnings},
                     {"slice_warnings", slice_warnings},
                     {"conflict", conflict},
                     {"toolpath_outside", result.toolpath_outside},
                     {"gcode_check", result.gcode_check_result.error_code},
                     {"gcode_check_area", check_area},
                     {"gcode_check_height", check_height},
                     {"unprintable_filaments", unprintable},
                     {"first_layer_seconds", result.initial_layer_time},
                     {"plate_checks", plate_checks},
                     {"flush", flush_report},
                     {"warnings", warning_texts}});
    } catch (const std::exception &e) {
        return emit({{"ok", false}, {"code", "slice-failed"}, {"error", e.what()}, {"warnings", warning_texts}});
    }
}

} // namespace

int main(int argc, char **argv)
{
    boost::nowide::args utf8_args(argc, argv);
    set_logging_level(1);

    Args args;
    std::string error;
    std::vector<std::string> words(argv + std::min(argc, 1), argv + argc);
    if (!words.empty() && words[0] == "--args-file") {
        if (words.size() != 2)
            return fail("--args-file takes one file and nothing else", "bad-arguments");
        const std::string file = words[1];
        words.clear();
        if (!read_args_file(file, words, error))
            return fail(error, "bad-arguments");
        if (!words.empty() && words[0] == "--args-file")
            return fail("an arguments file cannot name another arguments file", "bad-arguments");
    }
    if (!parse_args(words, args, error))
        return fail(error + ". Commands: version, profiles, slice", "bad-arguments");

    try {
        if (args.command == "version" || args.command == "--version")
            return cmd_version();
        if (args.command == "profiles")
            return cmd_profiles(args);
        if (args.command == "slice")
            return cmd_slice(args);
        if (args.command == "flush")
            return cmd_slice(args, true);
        return fail("unknown command: " + args.command + ". Commands: version, profiles, slice", "bad-arguments");
    } catch (const std::exception &e) {
        return fail(e.what(), "exception");
    } catch (...) {
        return fail("unknown failure", "exception");
    }
}
