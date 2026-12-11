// SPDX-License-Identifier: AGPL-3.0-or-later
#include "slicer.hpp"

#include <cmath>
#include <cstdint>
#include <unordered_map>

namespace bsg {

double signed_area(const Polygon &p) {
    double a = 0;
    for (std::size_t i = 0, n = p.size(); i < n; ++i) {
        const Point2 &u = p[i], &v = p[(i + 1) % n];
        a += u.x * v.y - v.x * u.y;
    }
    return a / 2.0;
}

double perimeter(const Polygon &p) {
    double len = 0;
    for (std::size_t i = 0, n = p.size(); i < n; ++i) {
        const Point2 &u = p[i], &v = p[(i + 1) % n];
        len += std::hypot(v.x - u.x, v.y - u.y);
    }
    return len;
}

namespace {

struct Segment {
    Point2 a, b;
};

std::int64_t quantize(double v) { return std::llround(v * 1e5); }

struct KeyHash {
    std::size_t operator()(const std::pair<std::int64_t, std::int64_t> &k) const {
        return std::hash<std::int64_t>()(k.first * 73856093LL ^ k.second * 19349663LL);
    }
};

std::vector<Segment> cut(const TriangleMesh &mesh, double z) {
    std::vector<Segment> out;
    for (const auto &f : mesh.faces) {
        const Vec3 *v[3] = {&mesh.vertices[f[0]], &mesh.vertices[f[1]], &mesh.vertices[f[2]]};
        Point2 pts[2];
        int n = 0;
        for (int e = 0; e < 3 && n < 2; ++e) {
            const Vec3 &p = *v[e], &q = *v[(e + 1) % 3];
            const bool p_above = p.z > z, q_above = q.z > z;
            if (p_above == q_above) continue;
            const double t = (z - p.z) / (q.z - p.z);
            pts[n++] = {p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t};
        }
        if (n != 2) continue;
        // Orient the segment so the solid is on its left, which makes outer
        // contours counter-clockwise and holes clockwise when seen from above.
        const Vec3 &a = *v[0], &b = *v[1], &c = *v[2];
        const double nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
        const double ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
        const double dx = pts[1].x - pts[0].x, dy = pts[1].y - pts[0].y;
        if (dx * -ny + dy * nx < 0) std::swap(pts[0], pts[1]);
        if (quantize(pts[0].x) == quantize(pts[1].x) && quantize(pts[0].y) == quantize(pts[1].y)) continue;
        out.push_back({pts[0], pts[1]});
    }
    return out;
}

void chain(const std::vector<Segment> &segs, Layer &layer) {
    using Key = std::pair<std::int64_t, std::int64_t>;
    std::unordered_multimap<Key, std::size_t, KeyHash> by_start;
    by_start.reserve(segs.size() * 2);
    for (std::size_t i = 0; i < segs.size(); ++i)
        by_start.emplace(Key{quantize(segs[i].a.x), quantize(segs[i].a.y)}, i);
    std::vector<bool> used(segs.size(), false);

    for (std::size_t start = 0; start < segs.size(); ++start) {
        if (used[start]) continue;
        used[start] = true;
        Polygon poly{segs[start].a};
        const Key first{quantize(segs[start].a.x), quantize(segs[start].a.y)};
        Point2 end = segs[start].b;
        bool closed = false;
        for (std::size_t guard = 0; guard <= segs.size(); ++guard) {
            const Key k{quantize(end.x), quantize(end.y)};
            if (k == first) { closed = true; break; }
            poly.push_back(end);
            auto range = by_start.equal_range(k);
            std::size_t next = segs.size();
            for (auto it = range.first; it != range.second; ++it)
                if (!used[it->second]) { next = it->second; break; }
            if (next == segs.size()) break;
            used[next] = true;
            end = segs[next].b;
        }
        if (closed && poly.size() >= 3 && std::fabs(signed_area(poly)) > 1e-9)
            layer.polygons.push_back(std::move(poly));
        else
            ++layer.open_chains;
    }
}

} // namespace

std::vector<Layer> slice_mesh(const TriangleMesh &mesh, const SliceParams &params) {
    std::vector<Layer> layers;
    const BoundingBox bb = mesh.bounding_box();
    if (bb.empty || params.layer_height <= 0 || params.first_layer_height <= 0) return layers;
    double bottom = bb.min.z;
    double h = params.first_layer_height;
    while (bottom < bb.max.z - 1e-9) {
        Layer layer;
        layer.height = h;
        layer.print_z = bottom + h;
        double z = bottom + h / 2.0;
        // Nudge the plane off any vertex height so every crossing is clean.
        for (const auto &v : mesh.vertices)
            if (v.z == z) { z += 1e-6; break; }
        layer.slice_z = z;
        chain(cut(mesh, z), layer);
        layers.push_back(std::move(layer));
        bottom += h;
        h = params.layer_height;
    }
    return layers;
}

} // namespace bsg
