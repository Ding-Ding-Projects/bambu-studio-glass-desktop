// SPDX-License-Identifier: AGPL-3.0-only
#pragma once

#include <boost/uuid/detail/sha1.hpp>
#include <iomanip>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

#include "libslic3r/GCode/PrintMelodyCatalog.hpp"
#include "libslic3r/PrintConfig.hpp"

namespace bsg_startup {

using namespace Slic3r;

inline std::string profile_start(const DynamicPrintConfig &config)
{
    const auto *option = config.option<ConfigOptionString>("machine_start_gcode");
    std::string result = option ? option->value : "";
    for (size_t n = result.find("\r\n"); n != std::string::npos; n = result.find("\r\n", n))
        result.erase(n, 1);
    return result;
}

// These are the reviewed decoded template strings at the pinned source commit.
// A user override, modified resource pack, or new template requires a fresh review.
inline std::string profile_digest(const std::string &code)
{
    boost::uuids::detail::sha1 hash;
    hash.process_bytes(code.data(), code.size());
    boost::uuids::detail::sha1::digest_type words;
    hash.get_digest(words);
    std::ostringstream stream;
    stream << std::hex << std::setfill('0');
    for (auto word : words)
        stream << std::setw(2 * sizeof(word)) << static_cast<unsigned>(word);
    return stream.str();
}

inline std::vector<std::string> modes(const std::string &printer, const DynamicPrintConfig &config)
{
    std::vector<std::string> supported{"normal"};
    if (printer == "Bambu Lab A1 0.4 nozzle" && profile_digest(profile_start(config)) == "2b09e8ac2c2f6a12b7cf49cc2bf88a08e3d7b6f9") {
        supported.emplace_back("express");
        supported.emplace_back("super-express");
    } else if (printer == "Bambu Lab A1 mini 0.4 nozzle" && profile_digest(profile_start(config)) == "370a5c1ae7ee069110cf2b8857da60e616d59f31") {
        supported.emplace_back("express");
    } else if (printer == "Bambu Lab X1 Carbon 0.4 nozzle" && profile_digest(profile_start(config)) == "741a7f2b2af8394a1deee98236525f69fef0449e") {
        supported.emplace_back("express");
    } else if (printer == "Bambu Lab P1S 0.4 nozzle" && profile_digest(profile_start(config)) == "8ca48aff67258eb6ac8335f53a10999df0037828") {
        supported.emplace_back("express");
    }
    if (printer == "Bambu Lab H2C 0.4 nozzle" && profile_digest(profile_start(config)) == "289bc15d4d7a91bfce141cee0abbe3f358d80c81") {
        supported.emplace_back("express");
        supported.emplace_back("super-express");
    }
    return supported;
}

inline void replace_stage(std::string &code, const std::string &from, const std::string &to, const std::string &replacement)
{
    const auto first = code.find(from);
    const auto last = first == std::string::npos ? first : code.find(to, first + from.size());
    if (last == std::string::npos || code.find(from, first + from.size()) != std::string::npos ||
        code.find(to, last + to.size()) != std::string::npos)
        throw std::runtime_error("the reviewed startup stage boundaries could not be verified");
    code.replace(first, last - first, replacement);
}

// Keep specific factory protection blocks eligible in every mode. The stock
// express branches also omit some detection routines used for safe operation.
inline void keep_protection(std::string &code, const std::string &stage)
{
    const std::string condition = "{if !express_print_mode}\n";
    const auto position = code.find(condition + stage);
    if (position == std::string::npos || code.find(condition + stage, position + condition.size()) != std::string::npos)
        throw std::runtime_error("the reviewed printer protection block could not be verified");
    code.replace(position, condition.size(), "{if 1 == 1}\n");
}

inline void apply(DynamicPrintConfig &config, const std::string &printer, const std::string &mode)
{
    if (mode == "normal") {
        config.set_key_value("express_print_mode", new ConfigOptionBool(false));
        return;
    }
    const auto supported = modes(printer, config);
    if (std::find(supported.begin(), supported.end(), mode) == supported.end())
        throw std::runtime_error("the selected printer and unmodified stock start template do not support this startup mode");
    if (const auto *lubricate = config.option<ConfigOptionBool>("lubricate_mode"); lubricate && lubricate->value)
        throw std::runtime_error("turn off Lubricate mode before selecting a quick startup");
    config.set_key_value("express_print_mode", new ConfigOptionBool(true));

    std::string code = profile_start(config);
    if (printer == "Bambu Lab A1 0.4 nozzle") {
        keep_protection(code, "M1002 judge_flag build_plate_detect_flag\n");
    } else if (printer == "Bambu Lab X1 Carbon 0.4 nozzle") {
        keep_protection(code, ";===== check scanner clarity ===========================\n");
        keep_protection(code, ";=========== laser and rgb calibration ===========\n");
    } else if (printer == "Bambu Lab H2C 0.4 nozzle") {
        keep_protection(code, "M972 S24 P0 T2000 ; live-view camera foolproof\n");
        keep_protection(code, "M1002 gcode_claim_action : 74 ; Heatbed surface foreign object detection\n");
        keep_protection(code, ";===== detection start =====\n");
    }

    if (mode == "super-express" && printer == "Bambu Lab H2C 0.4 nozzle") {
        // Work on the hash-pinned H2C template. Express already skips optional levelling and flow
        // calibration. Only the purge extrusion of the nozzle load line goes: its calibration
        // records, temperature wait, nozzle lift and z compensation stay.
        replace_stage(code, "{if nozzle_diameter_at_nozzle_id[initial_nozzle_id] == 0.8}\n    G1 E5", "    G91\n    G3 Z0.4 I1.217",
                      "    ; Super Express: separate purge line omitted.\n");
    } else if (mode == "super-express") {
        // Work on the hash-pinned A1 source template prior to placeholder expansion.
        // Keep the load/flush, runout and tangle commands and the factory shutdown.
        replace_stage(code, ";M1002 set_flag extrude_cali_flag=1\n", ";===== auto extrude cali end",
                      "; Super Express: optional flow calibration omitted.\n");
        replace_stage(code, ";===== bed leveling ==================================\n", ";===== home after wipe mouth end",
                      "G90\nG1 Z5 F1200\nG1 X0 Y0 F30000\nG29.2 S1\n"
                      "M190 S[bed_temperature_initial_layer_single]\nM109 S140\nM106 S0\nG28\n\n");
        replace_stage(code, "G1 X108.000 Y-0.500 F30000\n", ";========turn off light and wait extrude temperature",
                      "; Super Express: separate purge line omitted.\n"
                      "M109 S{nozzle_temperature_initial_layer[initial_extruder]}\n");
    }
    if (mode == "super-express") {
        const auto *melodies = config.option<ConfigOptionString>("phase_melodies");
        auto assignments = parse_phase_melodies(melodies ? melodies->value : "");
        for (const auto &phase : print_phases())
            if (std::string(phase.id) != "print_finish")
                assignments[phase.id] = "silent";
        config.set_key_value("phase_melodies", new ConfigOptionString(serialize_phase_melodies(assignments)));
    }
    config.set_key_value("machine_start_gcode", new ConfigOptionString(code));
}

// Sets the chamber heater to the print's chamber temperature as the very first command of the
// start G-code. M141 only sets the heater; nothing waits here, so preparation goes on while the
// chamber warms, and the start G-code's own wait for the chamber later still applies. Only a start
// G-code that heats the chamber itself gets it. Returns whether the line was added.
inline bool heat_chamber_first(DynamicPrintConfig &config)
{
    const std::string code = profile_start(config);
    if (code.find("M141 S[overall_chamber_temperature]") == std::string::npos)
        return false;
    std::string first = ";===== heat the chamber first =====\n";
    // The H2 printers heat only with the air duct in heating mode, as their own start G-code sets it.
    if (code.find("M145 P1") != std::string::npos)
        first += "{if (overall_chamber_temperature >= 40)}\nM145 P1 ; set airduct mode to heating mode\n{endif}\n";
    first += "M141 S[overall_chamber_temperature] ; start heating the chamber now, without waiting\n";
    config.set_key_value("machine_start_gcode", new ConfigOptionString(first + code));
    return true;
}

} // namespace bsg_startup
