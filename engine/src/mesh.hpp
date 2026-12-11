// Triangle mesh loading and measuring for the Bambu Studio Glass engine.
// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace bsg {

struct Vec3 {
    double x = 0, y = 0, z = 0;
};

struct BoundingBox {
    Vec3 min{0, 0, 0};
    Vec3 max{0, 0, 0};
    bool empty = true;
    void merge(const Vec3 &p);
    Vec3 size() const { return {max.x - min.x, max.y - min.y, max.z - min.z}; }
};

struct TriangleMesh {
    std::vector<Vec3> vertices;
    std::vector<std::array<std::uint32_t, 3>> faces;

    BoundingBox bounding_box() const;
    // Signed volume in cubic millimetres (positive for outward-facing triangles).
    double volume() const;
    double surface_area() const;
    // Moves the mesh so it sits on z = 0 with its footprint centred on (cx, cy).
    void place_on_bed(double cx, double cy);
    void translate(double dx, double dy, double dz);
    void scale(double factor);
};

struct LoadResult {
    bool ok = false;
    std::string error;
    std::string format;
    TriangleMesh mesh;
};

LoadResult load_stl(const std::string &path);
LoadResult load_obj(const std::string &path);
// Picks the reader from the file extension (.stl, .obj).
LoadResult load_model(const std::string &path);

// Writers, used by tests and by the export command.
bool save_stl_binary(const TriangleMesh &mesh, const std::string &path);
bool save_stl_ascii(const TriangleMesh &mesh, const std::string &path);

// A closed axis-aligned box, used by tests and the sample command.
TriangleMesh make_box(double sx, double sy, double sz);

} // namespace bsg
