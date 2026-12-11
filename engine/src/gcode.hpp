// G-code writing (wall-only preview prints) and G-code reading for the Preview.
// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once

#include "slicer.hpp"

#include <map>
#include <string>
#include <vector>

namespace bsg {

struct PrintParams {
    double nozzle_diameter = 0.4;
    double filament_diameter = 1.75;
    double line_width = 0.42;
    double print_speed = 60;    // mm/s
    double travel_speed = 200;  // mm/s
    int nozzle_temperature = 220;
    int bed_temperature = 55;
    double bed_size = 256;
};

struct GcodeStats {
    std::size_t layers = 0;
    double filament_mm = 0;
    double estimated_seconds = 0;
};

// Writes walls only: one loop along every contour. Infill, supports and
// multiple walls come from the full slicing engine in a later stage.
std::string write_gcode(const std::vector<Layer> &layers, const PrintParams &params, GcodeStats &stats);

struct PreviewLayer {
    double z = 0;
    // Extrusion segments by feature name, flattened as x0, y0, x1, y1.
    std::map<std::string, std::vector<float>> features;
    std::vector<float> travels;
    double extruded_mm = 0;
};

struct GcodePreview {
    std::vector<PreviewLayer> layers;
    std::size_t lines = 0;
    std::size_t segments = 0;
    bool truncated = false;
    double filament_mm = 0;
    double estimated_seconds = 0;
    double min_x = 0, min_y = 0, max_x = 0, max_y = 0;
};

// Reads G-code from Bambu Studio, Orca Slicer, PrusaSlicer or this engine.
// Stops storing segments after max_segments but keeps counting.
GcodePreview read_gcode(const std::string &text, std::size_t max_segments);

} // namespace bsg
