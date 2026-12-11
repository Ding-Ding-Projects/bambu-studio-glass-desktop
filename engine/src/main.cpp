// Command-line entry point for the Bambu Studio Glass engine. Every command
// prints one JSON object on standard output; failures print {"ok":false,...}
// and exit with a non-zero status.
// SPDX-License-Identifier: AGPL-3.0-or-later
#include "gcode.hpp"
#include "json.hpp"
#include "mesh.hpp"
#include "slicer.hpp"

#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>
#include <map>
#include <string>
#include <vector>

#ifndef BSG_ENGINE_VERSION
#define BSG_ENGINE_VERSION "0.1.0"
#endif

using namespace bsg;

namespace {

struct Args {
    std::string command;
    std::vector<std::string> positional;
    std::map<std::string, std::string> options;
    bool flag(const std::string &k) const { return options.count(k) > 0; }
    double number(const std::string &k, double fallback) const {
        auto it = options.find(k);
        if (it == options.end() || it->second.empty()) return fallback;
        char *end = nullptr;
        const double v = std::strtod(it->second.c_str(), &end);
        return end == it->second.c_str() ? fallback : v;
    }
    std::string text(const std::string &k) const {
        auto it = options.find(k);
        return it == options.end() ? std::string() : it->second;
    }
};

Args parse(int argc, char **argv) {
    Args a;
    for (int i = 1; i < argc; ++i) {
        std::string s = argv[i];
        if (s.rfind("--", 0) == 0) {
            const auto eq = s.find('=');
            if (eq != std::string::npos) {
                a.options[s.substr(2, eq - 2)] = s.substr(eq + 1);
            } else if (i + 1 < argc && std::string(argv[i + 1]).rfind("--", 0) != 0) {
                a.options[s.substr(2)] = argv[++i];
            } else {
                a.options[s.substr(2)] = "";
            }
        } else if (a.command.empty()) {
            a.command = s;
        } else {
            a.positional.push_back(s);
        }
    }
    return a;
}

int fail(const std::string &message) {
    Json j;
    j.begin_object().key("ok").value(false).key("error").value(message).end_object();
    std::cout << j.str() << std::endl;
    return 1;
}

void write_bbox(Json &j, const BoundingBox &bb) {
    j.key("min").begin_array().value(bb.min.x).value(bb.min.y).value(bb.min.z).end_array();
    j.key("max").begin_array().value(bb.max.x).value(bb.max.y).value(bb.max.z).end_array();
    const Vec3 s = bb.size();
    j.key("size").begin_array().value(s.x).value(s.y).value(s.z).end_array();
}

LoadResult load_for_command(const Args &a) {
    if (a.positional.empty()) return {false, "Give the path of a model file.", "", {}};
    LoadResult r = load_model(a.positional[0]);
    if (!r.ok) return r;
    const double scale = a.number("scale", 1.0);
    if (scale > 0 && scale != 1.0) r.mesh.scale(scale);
    const double bed = a.number("bed", 256.0);
    r.mesh.place_on_bed(bed / 2.0, bed / 2.0);
    return r;
}

int cmd_version() {
    Json j;
    j.begin_object().key("ok").value(true).key("name").value("bsg-engine")
        .key("version").value(BSG_ENGINE_VERSION)
        .key("commands").begin_array().value("version").value("info").value("slice").value("gcode").end_array()
        .end_object();
    std::cout << j.str() << std::endl;
    return 0;
}

int cmd_info(const Args &a) {
    LoadResult r = load_for_command(a);
    if (!r.ok) return fail(r.error);
    const TriangleMesh &m = r.mesh;
    Json j;
    j.begin_object().key("ok").value(true).key("format").value(r.format)
        .key("triangles").value(m.faces.size()).key("vertices").value(m.vertices.size())
        .key("volume_mm3").value(m.volume(), 3).key("area_mm2").value(m.surface_area(), 3);
    write_bbox(j, m.bounding_box());
    if (a.flag("mesh")) {
        j.key("positions").begin_array();
        for (const auto &v : m.vertices) j.value(v.x, 3).value(v.y, 3).value(v.z, 3);
        j.end_array().key("indices").begin_array();
        for (const auto &f : m.faces) j.value(std::size_t(f[0])).value(std::size_t(f[1])).value(std::size_t(f[2]));
        j.end_array();
    }
    j.end_object();
    std::cout << j.str() << std::endl;
    return 0;
}

int cmd_slice(const Args &a) {
    LoadResult r = load_for_command(a);
    if (!r.ok) return fail(r.error);
    const std::string out_path = a.text("out");
    if (out_path.empty()) return fail("Give --out with the path for the G-code file.");

    SliceParams sp;
    sp.layer_height = a.number("layer-height", 0.2);
    sp.first_layer_height = a.number("first-layer", sp.layer_height);
    if (sp.layer_height < 0.04 || sp.layer_height > 1.0) return fail("Layer height must be between 0.04 and 1 mm.");
    if (sp.first_layer_height < 0.04 || sp.first_layer_height > 1.0) return fail("First layer height must be between 0.04 and 1 mm.");

    PrintParams pp;
    pp.bed_size = a.number("bed", 256.0);
    pp.nozzle_diameter = a.number("nozzle", 0.4);
    pp.line_width = a.number("line-width", pp.nozzle_diameter * 1.05);
    pp.print_speed = a.number("speed", 60);
    pp.nozzle_temperature = int(a.number("nozzle-temp", 220));
    pp.bed_temperature = int(a.number("bed-temp", 55));

    const std::vector<Layer> layers = slice_mesh(r.mesh, sp);
    GcodeStats stats;
    const std::string gcode = write_gcode(layers, pp, stats);
    std::ofstream out(out_path, std::ios::binary);
    if (!out) return fail("The G-code file could not be written: " + out_path);
    out << gcode;
    out.close();
    if (!out) return fail("The G-code file could not be written: " + out_path);

    std::size_t polygons = 0, open = 0;
    for (const auto &l : layers) { polygons += l.polygons.size(); open += l.open_chains; }
    Json j;
    j.begin_object().key("ok").value(true).key("gcode").value(out_path)
        .key("layers").value(stats.layers).key("contours").value(polygons).key("open_chains").value(open)
        .key("filament_mm").value(stats.filament_mm, 2).key("estimated_seconds").value(stats.estimated_seconds, 0)
        .key("mode").value("walls-only").end_object();
    std::cout << j.str() << std::endl;
    return 0;
}

int cmd_gcode(const Args &a) {
    if (a.positional.empty()) return fail("Give the path of a G-code file.");
    std::ifstream in(a.positional[0], std::ios::binary);
    if (!in) return fail("The file could not be opened: " + a.positional[0]);
    const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    const auto max_segments = static_cast<std::size_t>(a.number("max-segments", 1500000));
    const GcodePreview p = read_gcode(text, max_segments);
    Json j;
    j.begin_object().key("ok").value(true).key("lines").value(p.lines).key("segments").value(p.segments)
        .key("truncated").value(p.truncated).key("filament_mm").value(p.filament_mm, 2)
        .key("estimated_seconds").value(p.estimated_seconds, 0)
        .key("bounds").begin_array().value(p.min_x, 3).value(p.min_y, 3).value(p.max_x, 3).value(p.max_y, 3).end_array()
        .key("layers").begin_array();
    for (const auto &L : p.layers) {
        j.begin_object().key("z").value(L.z, 3).key("extruded_mm").value(L.extruded_mm, 3).key("features").begin_object();
        for (const auto &kv : L.features) {
            j.key(kv.first).begin_array();
            for (float v : kv.second) j.value(double(v), 3);
            j.end_array();
        }
        j.end_object();
        if (!a.flag("no-travel")) {
            j.key("travels").begin_array();
            for (float v : L.travels) j.value(double(v), 3);
            j.end_array();
        }
        j.end_object();
    }
    j.end_array().end_object();
    std::cout << j.str() << std::endl;
    return 0;
}

} // namespace

int main(int argc, char **argv) {
    std::ios::sync_with_stdio(false);
    const Args a = parse(argc, argv);
    try {
        if (a.command.empty() || a.command == "version") return cmd_version();
        if (a.command == "info") return cmd_info(a);
        if (a.command == "slice") return cmd_slice(a);
        if (a.command == "gcode") return cmd_gcode(a);
        return fail("Unknown command: " + a.command);
    } catch (const std::exception &e) {
        return fail(std::string("The engine stopped: ") + e.what());
    }
}
