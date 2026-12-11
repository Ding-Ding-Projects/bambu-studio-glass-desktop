// Planar slicing: cuts a triangle mesh into closed contours per layer.
// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once

#include "mesh.hpp"

#include <vector>

namespace bsg {

struct Point2 {
    double x = 0, y = 0;
};

using Polygon = std::vector<Point2>;

struct Layer {
    double print_z = 0;   // top of the layer
    double height = 0;    // layer thickness
    double slice_z = 0;   // plane the contours were cut at
    std::vector<Polygon> polygons;
    std::size_t open_chains = 0; // segments that did not close (mesh holes)
};

struct SliceParams {
    double layer_height = 0.2;
    double first_layer_height = 0.2;
};

double signed_area(const Polygon &p);
double perimeter(const Polygon &p);

std::vector<Layer> slice_mesh(const TriangleMesh &mesh, const SliceParams &params);

} // namespace bsg
