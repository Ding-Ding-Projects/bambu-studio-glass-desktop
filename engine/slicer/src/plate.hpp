// SPDX-License-Identifier: AGPL-3.0-only
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <stdexcept>
#include <set>

#include <boost/nowide/fstream.hpp>
#include "nlohmann/json.hpp"
#include "libslic3r/BuildVolume.hpp"
#include "libslic3r/Model.hpp"
#include "libslic3r/Print.hpp"
#include "libslic3r/TriangleSelector.hpp"

namespace bsg_plate {

using nlohmann::json;
using namespace Slic3r;

inline std::vector<int> integer_list(const json &row, unsigned limit, bool permutation)
{
    if (!row.is_array() || row.size() > 32 || (permutation && row.size() != limit))
        throw std::runtime_error("list must name each configured Ink slot exactly once");
    std::vector<int> result;
    for (const auto &entry : row) {
        if (!entry.is_number_integer() || entry < 1 || entry > limit)
            throw std::runtime_error("list contains an unconfigured Ink slot or physical tool");
        int value = entry.get<int>();
        if (permutation && std::find(result.begin(), result.end(), value) != result.end())
            throw std::runtime_error("Ink sequence repeats a slot");
        result.push_back(value);
    }
    return result;
}

inline void apply_settings(DynamicPrintConfig &config, const json &settings, unsigned inks, unsigned tools)
{
    if (!settings.is_object())
        throw std::runtime_error("plate settings must be an object");
    ConfigSubstitutionContext substitutions(ForwardCompatibilitySubstitutionRule::Disable);
    std::vector<int> first, other;
    // ConfigOptionInt takes a signed int. The number of sequences is capped at 64.
    int count = 0;
    for (const auto &[key, value] : settings.items()) {
        if (key == "bedType") {
            const auto bed = value.get<std::string>();
            if (bed.empty() || bed == "Default")
                throw std::runtime_error("select a build plate or leave it unset to inherit");
            config.set_deserialize("curr_bed_type", bed, substitutions);
        } else if (key == "printSequence") {
            const auto sequence = value.get<std::string>();
            if (sequence != "by layer" && sequence != "by object")
                throw std::runtime_error("invalid print sequence");
            config.set_deserialize("print_sequence", sequence, substitutions);
        } else if (key == "spiralMode") {
            config.set_key_value("spiral_mode", new ConfigOptionBool(value.get<bool>()));
        } else if (key == "chamberFirst") {
            // Applied to the start G-code after the startup mode (bsg_startup::heat_chamber_first).
            if (!value.is_boolean())
                throw std::runtime_error("invalid chamber heating setting");
        } else if (key == "firstLayerSequence") {
            first = integer_list(value, inks, true);
        } else if (key == "otherLayersSequence") {
            if (!value.is_array() || value.size() > 64)
                throw std::runtime_error("too many other-layer sequences");
            int last = 1;
            for (const auto &row : value) {
                if (!row.is_array() || row.size() != 2 + inks || !row[0].is_number_integer() ||
                    !row[1].is_number_integer() || row[0] <= last || row[1] < row[0] || row[1] > 2147483646)
                    throw std::runtime_error("layer ranges must be in order, without overlaps, and start at layer 2 or later");
                other.push_back(row[0].get<int>());
                other.push_back(row[1].get<int>());
                last = other.back();
                const json slots = json::array_t(row.begin() + 2, row.end());
                const auto sequence = integer_list(slots, inks, true);
                other.insert(other.end(), sequence.begin(), sequence.end());
                ++count;
            }
        } else if (key == "inkGrouping") {
            const auto group = integer_list(value, tools, false);
            if (group.size() != inks)
                throw std::runtime_error("Ink grouping needs one physical tool per configured Ink slot");
            config.set_key_value("filament_map", new ConfigOptionInts(group));
            config.set_key_value("filament_map_mode", new ConfigOptionEnum<FilamentMapMode>(fmmManual));
        } else {
            throw std::runtime_error("unknown plate setting: " + key);
        }
    }

    if (count && config.has("print_sequence") && config.opt_enum<PrintSequence>("print_sequence") == PrintSequence::ByObject)
        throw std::runtime_error("other-layer Ink sequences require By layer printing");

    if (!first.empty())
        config.set_key_value("first_layer_print_sequence", new ConfigOptionInts(first));
    if (count) {
        config.set_key_value("other_layers_print_sequence", new ConfigOptionInts(other));
        config.set_key_value("other_layers_print_sequence_nums", new ConfigOptionInt(count));
    }
}

inline uint32_t read_u32(std::istream &in)
{
    uint8_t bytes[4];
    if (!in.read(reinterpret_cast<char *>(bytes), sizeof(bytes)))
        throw std::runtime_error("incomplete positioned plate");
    return uint32_t(bytes[0]) | uint32_t(bytes[1]) << 8 | uint32_t(bytes[2]) << 16 | uint32_t(bytes[3]) << 24;
}

inline float read_coord(std::istream &in)
{
    const auto bits = read_u32(in);
    static_assert(sizeof(float) == sizeof(bits));
    float position;
    std::memcpy(&position, &bits, sizeof(position));
    if (!std::isfinite(position))
        throw std::runtime_error("a positioned object contains a non-finite coordinate");
    return position;
}

inline indexed_triangle_set read_mesh(std::istream &in, uint32_t vertices_count, uint32_t triangles_count)
{
    indexed_triangle_set mesh;
    mesh.vertices.reserve(vertices_count);
    mesh.indices.reserve(triangles_count);
    for (uint32_t v = 0; v < vertices_count; ++v) {
        const float x = read_coord(in);
        const float y = read_coord(in);
        const float z = read_coord(in);
        mesh.vertices.emplace_back(x, y, z);
    }
    for (uint32_t t = 0; t < triangles_count; ++t) {
        const auto a = read_u32(in);
        const auto b = read_u32(in);
        const auto c = read_u32(in);
        if (a >= vertices_count || b >= vertices_count || c >= vertices_count)
            throw std::runtime_error("a positioned object has an out-of-range triangle index");
        mesh.indices.emplace_back(int(a), int(b), int(c));
    }
    return mesh;
}

// The settings a modifier may change, as Bambu Studio's object list offers them first.
inline bool modifier_key(const std::string &key)
{
    static const std::set<std::string> keys = {"sparse_infill_density", "sparse_infill_pattern", "wall_loops",
                                               "top_shell_layers", "bottom_shell_layers"};
    return keys.count(key) > 0;
}

// The extra volumes of one object, in the same bed coordinates as its first part.
inline void read_extras(std::istream &in, std::streamoff size, ModelObject &object, const BuildVolume &volume, int slot, const std::string &name)
{
    const uint32_t count = read_u32(in);
    if (count > 32)
        throw std::runtime_error("an object holds more than 32 extra volumes");
    for (uint32_t i = 0; i < count; ++i) {
        const uint32_t type = read_u32(in);
        const uint32_t settings_length = read_u32(in);
        if (type > uint32_t(ModelVolumeType::SUPPORT_ENFORCER) || settings_length > 4096)
            throw std::runtime_error("invalid extra volume in positioned plate");
        std::string text(settings_length, '\0');
        if (settings_length && !in.read(text.data(), text.size()))
            throw std::runtime_error("incomplete positioned plate");
        const uint32_t vertices_count = read_u32(in);
        const uint32_t triangles_count = read_u32(in);
        if (!(vertices_count && vertices_count <= 3000000) || !(triangles_count && triangles_count <= 6000000))
            throw std::runtime_error("invalid extra volume geometry in positioned plate");
        if (size - in.tellg() < std::streamoff(12 * (uint64_t(vertices_count) + triangles_count)))
            throw std::runtime_error("incomplete positioned plate");
        indexed_triangle_set mesh = read_mesh(in, vertices_count, triangles_count);
        const auto kind = ModelVolumeType(int(type));
        if (kind == ModelVolumeType::MODEL_PART &&
            volume.object_state(mesh, Transform3f::Identity(), false) != BuildVolume::ObjectState::Inside)
            throw std::runtime_error("a part of " + name + " is outside the selected printer's build volume");
        auto *extra = object.add_volume(TriangleMesh(std::move(mesh)), kind, false);
        static const char *names[] = {"Part", "Negative part", "Modifier", "Support blocker", "Support enforcer"};
        extra->name = name + " " + names[type] + " " + std::to_string(i + 1);
        if (kind == ModelVolumeType::MODEL_PART)
            extra->config.set_key_value("extruder", new ConfigOptionInt(slot));
        if (!settings_length)
            continue;
        if (kind != ModelVolumeType::PARAMETER_MODIFIER)
            throw std::runtime_error("only a modifier carries settings");
        const json settings = json::parse(text, nullptr, false);
        if (!settings.is_object() || settings.size() > 8)
            throw std::runtime_error("a modifier's settings could not be read");
        ConfigSubstitutionContext context(ForwardCompatibilitySubstitutionRule::Disable);
        for (const auto &[key, value] : settings.items()) {
            if (!modifier_key(key) || !value.is_string() || value.get<std::string>().size() > 40)
                throw std::runtime_error("a modifier names a setting it may not change: " + key.substr(0, 40));
            extra->config.set_deserialize(key, value.get<std::string>(), context);
        }
    }
}

// The painting on an object's first part, as Bambu Studio's Support, Seam and Colour painting
// keep it: one byte per triangle of that part, in the order the part's triangles were written.
// Supports and seam take 1 (here) or 2 (not here); colour takes the 1-based Ink slot; 0 is
// unpainted. kinds says which of the three follow: 1 supports, 2 seam, 4 colour, in that order.
inline size_t read_paint(std::istream &in, std::streamoff size, ModelVolume &part, uint32_t triangles, unsigned inks, const std::string &name)
{
    const uint32_t kinds = read_u32(in);
    if (kinds > 7)
        throw std::runtime_error("invalid painting in positioned plate");
    struct Kind { uint32_t bit; FacetsAnnotation ModelVolume::*facets; unsigned limit; const char *label; };
    const Kind list[] = {{1, &ModelVolume::supported_facets, 2, "support"},
                         {2, &ModelVolume::seam_facets, 2, "seam"},
                         {4, &ModelVolume::mmu_segmentation_facets, inks, "colour"}};
    std::vector<uint8_t> states(triangles);
    size_t painted = 0;
    for (const auto &kind : list) {
        if (!(kinds & kind.bit))
            continue;
        if (size - in.tellg() < std::streamoff(triangles) || !in.read(reinterpret_cast<char *>(states.data()), triangles))
            throw std::runtime_error("incomplete positioned plate");
        TriangleSelector selector(part.mesh());
        bool any = false;
        for (uint32_t t = 0; t < triangles; ++t) {
            if (!states[t])
                continue;
            if (states[t] > kind.limit)
                throw std::runtime_error(std::string("the ") + kind.label + " painting on " + name +
                                         " uses an Ink slot or a state that is not set up");
            selector.set_facet(int(t), EnforcerBlockerType(states[t]));
            any = true;
        }
        if (any) {
            (part.*kind.facets).set(selector);
            ++painted;
        }
    }
    return painted;
}

// The settings a Bambu Studio project keeps on one object (Metadata/model_settings.config), such as
// its own infill, wall loops or layer height. Only keys of the slicing library's object and region
// settings are applied, as Bambu Studio applies them; any other key is left out and counted.
struct ObjectSettingsResult { size_t applied = 0; std::vector<std::string> skipped; };

inline void read_object_settings(std::istream &in, std::streamoff size, ModelObject &object, const std::string &name, ObjectSettingsResult &result)
{
    static const std::set<std::string> allowed = [] {
        std::set<std::string> keys;
        for (const auto &key : PrintObjectConfig().keys()) keys.insert(key);
        for (const auto &key : PrintRegionConfig().keys()) keys.insert(key);
        // The Ink slot of an object comes from the plate itself.
        keys.erase("extruder");
        return keys;
    }();
    const uint32_t length = read_u32(in);
    if (length > 65536 || size - in.tellg() < std::streamoff(length))
        throw std::runtime_error("invalid object settings in positioned plate");
    if (!length)
        return;
    std::string text(length, '\0');
    if (!in.read(text.data(), text.size()))
        throw std::runtime_error("incomplete positioned plate");
    const json settings = json::parse(text, nullptr, false);
    if (!settings.is_object() || settings.size() > 128)
        throw std::runtime_error("the settings of " + name + " could not be read");
    ConfigSubstitutionContext context(ForwardCompatibilitySubstitutionRule::Disable);
    for (const auto &[key, value] : settings.items()) {
        if (!value.is_string() || value.get<std::string>().size() > 2000)
            throw std::runtime_error("a setting of " + name + " is not text: " + key.substr(0, 60));
        if (!allowed.count(key)) {
            if (result.skipped.size() < 32)
                result.skipped.push_back(key.substr(0, 60));
            continue;
        }
        try {
            object.config.set_deserialize(key, value.get<std::string>(), context);
        } catch (const std::exception &) {
            throw std::runtime_error("the setting " + key.substr(0, 60) + " of " + name + " has a value the slicer cannot read");
        }
        ++result.applied;
    }
}

// The desktop writer already applies every placement, orientation and scale.
// Keep the geometry in those bed coordinates and create one instance per object.
inline Model read_model(const std::string &path, const DynamicPrintConfig &config, unsigned inks, size_t *painted = nullptr, ObjectSettingsResult *settings_result = nullptr)
{
    boost::nowide::ifstream in(path, std::ios::binary | std::ios::ate);
    const auto size = in.tellg();
    if (size < 12 || size > 256 * 1024 * 1024)
        throw std::runtime_error("invalid positioned plate size");
    in.seekg(0);
    char magic[8];
    if (!in.read(magic, sizeof(magic)))
        throw std::runtime_error("unsupported positioned plate version");
    const std::string version(magic, sizeof(magic));
    if (version != "BSGPLT01" && version != "BSGPLT02" && version != "BSGPLT03" && version != "BSGPLT04")
        throw std::runtime_error("unsupported positioned plate version");
    // Version 2 adds, after each object, the extra volumes Bambu Studio keeps on an object:
    // parts (a cut plug), modifiers with their own settings, negative parts (a cut hole),
    // support blockers and support enforcers. Version 3 adds, after those, the painting on
    // the object's first part (read_paint). Version 4 adds, after the painting, the settings
    // a Bambu Studio project keeps on the object itself (read_object_settings).
    const bool object_settings = version == "BSGPLT04";
    const bool paint = object_settings || version == "BSGPLT03";
    const bool extras = paint || version == "BSGPLT02";
    const uint32_t count = read_u32(in);
    if (count == 0 || count > 64)
        throw std::runtime_error("a positioned plate must hold from 1 to 64 objects");

    const auto area = config.option<ConfigOptionPoints>("printable_area");
    const auto height = config.option<ConfigOptionFloat>("printable_height");
    if (!area || !height)
        throw std::runtime_error("the printer preset has no build volume");
    const BuildVolume volume(area->values, height->value, {}, {});
    if (!volume.valid())
        throw std::runtime_error("the printer preset has an invalid build volume");

    Model model;
    size_t painted_objects = 0;
    ObjectSettingsResult settings_seen;
    for (uint32_t i = 0; i < count; ++i) {
        const auto name_length = read_u32(in);
        const auto vertices_count = read_u32(in);
        const auto triangles_count = read_u32(in);
        const auto slot = read_u32(in);
        if (name_length > 800 || !(vertices_count && vertices_count <= 3000000) ||
            !(triangles_count && triangles_count <= 6000000) || slot == 0 || slot > inks)
            throw std::runtime_error("invalid object geometry or Ink slot in positioned plate");
        const auto bytes = uint64_t(name_length) + 12 * (uint64_t(vertices_count) + triangles_count);
        if (size - in.tellg() < std::streamoff(bytes))
            throw std::runtime_error("incomplete positioned plate");
        std::string name(name_length, '\0');
        if (!in.read(name.data(), name.size()) || name.find_first_of("\r\n") != std::string::npos ||
            name.find('\0') != std::string::npos)
            throw std::runtime_error("invalid name in positioned plate");

        indexed_triangle_set mesh = read_mesh(in, vertices_count, triangles_count);
        if (volume.object_state(mesh, Transform3f::Identity(), false) != BuildVolume::ObjectState::Inside)
            throw std::runtime_error(name + " is outside the selected printer's build volume");
        auto *object = model.add_object();
        object->name = name;
        object->config.set_key_value("extruder", new ConfigOptionInt(int(slot)));
        auto *part = object->add_volume(TriangleMesh(std::move(mesh)), ModelVolumeType::MODEL_PART, false);
        part->name = name;
        part->config.set_key_value("extruder", new ConfigOptionInt(int(slot)));
        if (extras)
            read_extras(in, size, *object, volume, int(slot), name);
        if (paint && read_paint(in, size, *part, triangles_count, inks, name))
            ++painted_objects;
        if (object_settings)
            read_object_settings(in, size, *object, name, settings_seen);
        object->add_instance();
    }
    if (in.peek() != std::char_traits<char>::eof())
        throw std::runtime_error("unexpected data after positioned plate geometry");
    if (painted)
        *painted = painted_objects;
    if (settings_result)
        *settings_result = settings_seen;
    return model;
}

// The positioned import leaves the sole volume and instance at identity. Keep the
// model coordinates exactly as written when checking the chosen print tool.
inline void validate_tool_areas(const Model &model, const Print &print, size_t tools, bool resolved)
{
    if (tools < 2)
        return;

    const auto &config = print.config();
    const auto &areas = config.extruder_printable_area.values;
    const auto &heights = config.extruder_printable_height.values;
    if (areas.size() != tools || heights.size() != tools)
        throw std::runtime_error("the selected printer does not specify all tool travel areas");
    std::vector<BuildVolume> tool_areas;
    tool_areas.reserve(tools);
    for (size_t i = 0; i < tools; ++i) {
        // The preset coordinates are already in bed space. Apply no extra offset.
        const double limit = heights[i] > 0 ? heights[i] : config.printable_height.value;
        tool_areas.emplace_back(areas[i], limit, std::vector<Slic3r::Pointfs>{}, std::vector<double>{});
        if (!tool_areas.back().valid())
            throw std::runtime_error("the selected printer has an invalid tool travel area");
    }

    const auto map = print.get_filament_maps();
    const auto group = resolved ? print.get_nozzle_group_result() : nullptr;
    for (const ModelObject *object : model.objects) {
        const int filament = object->config.extruder() - 1;
        std::set<int> assigned;
        if (group) {
            // Dynamic Auto grouping can use more than one tool for the same Ink.
            for (const auto &nozzle : group->get_nozzles_for_filament(filament))
                assigned.insert(nozzle.extruder_id);
        }
        if (assigned.empty() && filament >= 0 && size_t(filament) < map.size())
            assigned.insert(map[filament] - 1);
        for (int tool : assigned) {
            if (tool < 0 || size_t(tool) >= tools)
                throw std::runtime_error("no physical tool was resolved for " + object->name);
            if (tool_areas[tool].object_state(object->volumes.front()->mesh().its, Transform3f::Identity(), false) != BuildVolume::ObjectState::Inside)
                throw std::runtime_error(object->name + " is outside the printable area or height of tool " + std::to_string(tool + 1));
        }
        if (assigned.empty())
            throw std::runtime_error("no physical tool was resolved for " + object->name);
    }
}

} // namespace bsg_plate
