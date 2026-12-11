// SPDX-License-Identifier: AGPL-3.0-or-later
#include "mesh.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstring>
#include <fstream>
#include <iterator>
#include <map>
#include <sstream>
#include <tuple>

namespace bsg {

void BoundingBox::merge(const Vec3 &p) {
    if (empty) {
        min = max = p;
        empty = false;
        return;
    }
    min.x = std::min(min.x, p.x); min.y = std::min(min.y, p.y); min.z = std::min(min.z, p.z);
    max.x = std::max(max.x, p.x); max.y = std::max(max.y, p.y); max.z = std::max(max.z, p.z);
}

BoundingBox TriangleMesh::bounding_box() const {
    BoundingBox bb;
    for (const auto &v : vertices) bb.merge(v);
    return bb;
}

double TriangleMesh::volume() const {
    double sum = 0;
    for (const auto &f : faces) {
        const Vec3 &a = vertices[f[0]], &b = vertices[f[1]], &c = vertices[f[2]];
        sum += a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x);
    }
    return sum / 6.0;
}

double TriangleMesh::surface_area() const {
    double sum = 0;
    for (const auto &f : faces) {
        const Vec3 &a = vertices[f[0]], &b = vertices[f[1]], &c = vertices[f[2]];
        const double ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
        const double vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
        const double cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        sum += 0.5 * std::sqrt(cx * cx + cy * cy + cz * cz);
    }
    return sum;
}

void TriangleMesh::translate(double dx, double dy, double dz) {
    for (auto &v : vertices) { v.x += dx; v.y += dy; v.z += dz; }
}

void TriangleMesh::scale(double factor) {
    for (auto &v : vertices) { v.x *= factor; v.y *= factor; v.z *= factor; }
}

void TriangleMesh::place_on_bed(double cx, double cy) {
    const BoundingBox bb = bounding_box();
    if (bb.empty) return;
    translate(cx - (bb.min.x + bb.max.x) / 2.0, cy - (bb.min.y + bb.max.y) / 2.0, -bb.min.z);
}

namespace {

std::string lower_ext(const std::string &path) {
    const auto dot = path.find_last_of('.');
    if (dot == std::string::npos) return {};
    std::string ext = path.substr(dot + 1);
    std::transform(ext.begin(), ext.end(), ext.begin(), [](unsigned char c) { return char(std::tolower(c)); });
    return ext;
}

// Merges vertices that share exact coordinates so the mesh is indexed.
struct VertexWelder {
    std::map<std::tuple<float, float, float>, std::uint32_t> index;
    TriangleMesh &mesh;
    explicit VertexWelder(TriangleMesh &m) : mesh(m) {}
    std::uint32_t add(float x, float y, float z) {
        auto key = std::make_tuple(x, y, z);
        auto it = index.find(key);
        if (it != index.end()) return it->second;
        const auto id = static_cast<std::uint32_t>(mesh.vertices.size());
        mesh.vertices.push_back({x, y, z});
        index.emplace(key, id);
        return id;
    }
    void add_triangle(const float *p) {
        const std::uint32_t a = add(p[0], p[1], p[2]);
        const std::uint32_t b = add(p[3], p[4], p[5]);
        const std::uint32_t c = add(p[6], p[7], p[8]);
        if (a == b || b == c || a == c) return; // degenerate
        mesh.faces.push_back({a, b, c});
    }
};

bool read_file(const std::string &path, std::string &out) {
    std::ifstream in(path, std::ios::binary);
    if (!in) return false;
    out.assign(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
    return true;
}

LoadResult parse_stl_binary(const std::string &data) {
    LoadResult r;
    r.format = "stl-binary";
    std::uint32_t count = 0;
    std::memcpy(&count, data.data() + 80, 4);
    if (data.size() < 84 + std::uint64_t(count) * 50) {
        r.error = "The binary STL file is shorter than its triangle count says.";
        return r;
    }
    VertexWelder weld(r.mesh);
    r.mesh.faces.reserve(count);
    const char *p = data.data() + 84;
    for (std::uint32_t i = 0; i < count; ++i, p += 50) {
        float tri[9];
        std::memcpy(tri, p + 12, sizeof(tri));
        weld.add_triangle(tri);
    }
    r.ok = true;
    return r;
}

LoadResult parse_stl_ascii(const std::string &data) {
    LoadResult r;
    r.format = "stl-ascii";
    std::istringstream in(data);
    std::string word;
    float tri[9];
    int n = 0;
    VertexWelder weld(r.mesh);
    while (in >> word) {
        if (word == "vertex") {
            if (n >= 9) { r.error = "A facet in the ASCII STL file has more than three vertices."; return r; }
            in >> tri[n] >> tri[n + 1] >> tri[n + 2];
            if (!in) { r.error = "The ASCII STL file has a vertex that is not three numbers."; return r; }
            n += 3;
        } else if (word == "endfacet") {
            if (n == 9) weld.add_triangle(tri);
            n = 0;
        }
    }
    r.ok = !r.mesh.faces.empty();
    if (!r.ok) r.error = "The ASCII STL file has no triangles.";
    return r;
}

} // namespace

LoadResult load_stl(const std::string &path) {
    std::string data;
    if (!read_file(path, data)) return {false, "The file could not be opened: " + path, "stl", {}};
    if (data.size() >= 84) {
        std::uint32_t count = 0;
        std::memcpy(&count, data.data() + 80, 4);
        // A binary file's size matches its triangle count exactly; ASCII files that start
        // with "solid" never do, so the size check decides between the two.
        if (84 + std::uint64_t(count) * 50 == data.size()) return parse_stl_binary(data);
    }
    if (data.compare(0, 5, "solid") == 0) return parse_stl_ascii(data);
    if (data.size() >= 84) return parse_stl_binary(data);
    return {false, "The file is not an STL file.", "stl", {}};
}

LoadResult load_obj(const std::string &path) {
    LoadResult r;
    r.format = "obj";
    std::ifstream in(path);
    if (!in) { r.error = "The file could not be opened: " + path; return r; }
    std::string line;
    while (std::getline(in, line)) {
        std::istringstream ls(line);
        std::string tag;
        ls >> tag;
        if (tag == "v") {
            Vec3 v;
            ls >> v.x >> v.y >> v.z;
            r.mesh.vertices.push_back(v);
        } else if (tag == "f") {
            std::vector<long> idx;
            std::string tok;
            while (ls >> tok) {
                const long i = std::stol(tok.substr(0, tok.find('/')));
                idx.push_back(i < 0 ? long(r.mesh.vertices.size()) + i : i - 1);
            }
            for (std::size_t k = 2; k < idx.size(); ++k) {
                const long a = idx[0], b = idx[k - 1], c = idx[k];
                const long n = long(r.mesh.vertices.size());
                if (a < 0 || b < 0 || c < 0 || a >= n || b >= n || c >= n) {
                    r.error = "The OBJ file refers to a vertex that does not exist.";
                    return r;
                }
                r.mesh.faces.push_back({std::uint32_t(a), std::uint32_t(b), std::uint32_t(c)});
            }
        }
    }
    r.ok = !r.mesh.faces.empty();
    if (!r.ok) r.error = "The OBJ file has no faces.";
    return r;
}

LoadResult load_model(const std::string &path) {
    const std::string ext = lower_ext(path);
    if (ext == "stl") return load_stl(path);
    if (ext == "obj") return load_obj(path);
    return {false, "This file type is not supported yet. Use STL or OBJ.", ext, {}};
}

bool save_stl_binary(const TriangleMesh &mesh, const std::string &path) {
    std::ofstream out(path, std::ios::binary);
    if (!out) return false;
    char header[80] = {};
    std::strncpy(header, "Bambu Studio Glass engine", sizeof(header) - 1);
    out.write(header, 80);
    const auto count = static_cast<std::uint32_t>(mesh.faces.size());
    out.write(reinterpret_cast<const char *>(&count), 4);
    for (const auto &f : mesh.faces) {
        float rec[12] = {};
        for (int k = 0; k < 3; ++k) {
            const Vec3 &v = mesh.vertices[f[k]];
            rec[3 + k * 3] = float(v.x); rec[4 + k * 3] = float(v.y); rec[5 + k * 3] = float(v.z);
        }
        out.write(reinterpret_cast<const char *>(rec), sizeof(rec));
        const std::uint16_t attr = 0;
        out.write(reinterpret_cast<const char *>(&attr), 2);
    }
    return bool(out);
}

bool save_stl_ascii(const TriangleMesh &mesh, const std::string &path) {
    std::ofstream out(path);
    if (!out) return false;
    out << "solid bsg\n";
    for (const auto &f : mesh.faces) {
        out << " facet normal 0 0 0\n  outer loop\n";
        for (int k = 0; k < 3; ++k) {
            const Vec3 &v = mesh.vertices[f[k]];
            out << "   vertex " << v.x << ' ' << v.y << ' ' << v.z << '\n';
        }
        out << "  endloop\n endfacet\n";
    }
    out << "endsolid bsg\n";
    return bool(out);
}

TriangleMesh make_box(double sx, double sy, double sz) {
    TriangleMesh m;
    m.vertices = {{0, 0, 0}, {sx, 0, 0}, {sx, sy, 0}, {0, sy, 0},
                  {0, 0, sz}, {sx, 0, sz}, {sx, sy, sz}, {0, sy, sz}};
    m.faces = {{0, 2, 1}, {0, 3, 2}, {4, 5, 6}, {4, 6, 7}, {0, 1, 5}, {0, 5, 4},
               {1, 2, 6}, {1, 6, 5}, {2, 3, 7}, {2, 7, 6}, {3, 0, 4}, {3, 4, 7}};
    return m;
}

} // namespace bsg
