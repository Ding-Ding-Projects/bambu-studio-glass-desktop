// Unit tests for the Bambu Studio Glass engine. No framework: each check
// prints its name and the run fails if any check fails.
// SPDX-License-Identifier: AGPL-3.0-or-later
#include "gcode.hpp"
#include "mesh.hpp"
#include "slicer.hpp"

#include <cmath>
#include <cstdio>
#include <iostream>
#include <string>

using namespace bsg;

namespace {
int failures = 0;
int checks = 0;

void check(bool ok, const std::string &name) {
    ++checks;
    if (!ok) {
        ++failures;
        std::cout << "FAIL " << name << "\n";
    }
}

bool near(double a, double b, double tol) { return std::fabs(a - b) <= tol; }

std::string temp_path(const std::string &name) {
    return std::string("bsg_test_") + name;
}

void test_box_measures() {
    const TriangleMesh box = make_box(10, 20, 30);
    check(near(box.volume(), 6000, 1e-9), "box volume is 6000 mm3");
    check(near(box.surface_area(), 2 * (200 + 300 + 600), 1e-9), "box area is 2200 mm2");
    const BoundingBox bb = box.bounding_box();
    check(near(bb.size().x, 10, 1e-12) && near(bb.size().y, 20, 1e-12) && near(bb.size().z, 30, 1e-12), "box size");
}

void test_place_on_bed() {
    TriangleMesh box = make_box(10, 10, 10);
    box.translate(-50, 7, 3);
    box.place_on_bed(128, 128);
    const BoundingBox bb = box.bounding_box();
    check(near(bb.min.z, 0, 1e-12), "placed mesh sits on z = 0");
    check(near((bb.min.x + bb.max.x) / 2, 128, 1e-12) && near((bb.min.y + bb.max.y) / 2, 128, 1e-12), "placed mesh is centred");
}

void test_stl_round_trip() {
    const TriangleMesh box = make_box(12, 8, 4);
    const std::string bin = temp_path("box_bin.stl"), asc = temp_path("box_ascii.stl");
    check(save_stl_binary(box, bin), "write binary STL");
    check(save_stl_ascii(box, asc), "write ASCII STL");
    const LoadResult rb = load_model(bin), ra = load_model(asc);
    check(rb.ok && rb.format == "stl-binary", "read binary STL");
    check(ra.ok && ra.format == "stl-ascii", "read ASCII STL");
    check(rb.mesh.faces.size() == 12 && rb.mesh.vertices.size() == 8, "binary STL welds to 8 vertices");
    check(ra.mesh.faces.size() == 12 && ra.mesh.vertices.size() == 8, "ASCII STL welds to 8 vertices");
    check(near(rb.mesh.volume(), 384, 1e-3) && near(ra.mesh.volume(), 384, 1e-3), "STL volume survives the round trip");
    std::remove(bin.c_str());
    std::remove(asc.c_str());
}

void test_obj_reader() {
    const std::string path = temp_path("quad.obj");
    {
        FILE *f = std::fopen(path.c_str(), "w");
        std::fputs("v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nf 1 2 3 4\nf 1/1/1 2/2/2 5/5/5\n", f);
        std::fclose(f);
    }
    const LoadResult r = load_model(path);
    check(r.ok && r.mesh.faces.size() == 3, "OBJ quad splits into two triangles plus one");
    std::remove(path.c_str());
    check(!load_model("missing.xyz").ok, "unknown extension is refused");
}

void test_slice_box() {
    TriangleMesh box = make_box(20, 10, 2);
    box.place_on_bed(128, 128);
    SliceParams sp;
    sp.layer_height = 0.2;
    sp.first_layer_height = 0.2;
    const auto layers = slice_mesh(box, sp);
    check(layers.size() == 10, "2 mm box gives 10 layers of 0.2 mm");
    bool all_ok = true;
    for (const auto &l : layers) {
        if (l.polygons.size() != 1 || l.open_chains != 0) { all_ok = false; break; }
        const double area = signed_area(l.polygons[0]);
        if (!near(area, 200, 1e-6) || !near(perimeter(l.polygons[0]), 60, 1e-6)) all_ok = false;
    }
    check(all_ok, "every layer is one counter-clockwise 20 x 10 contour");
    check(near(layers.back().print_z, 2.0, 1e-9), "last layer tops out at 2 mm");
}

void test_slice_hole() {
    // A 30 x 30 frame with a 10 x 10 hole, built from four boxes.
    TriangleMesh frame;
    auto add = [&](double x, double y, double sx, double sy) {
        TriangleMesh b = make_box(sx, sy, 1);
        b.translate(x, y, 0);
        const auto base = static_cast<std::uint32_t>(frame.vertices.size());
        frame.vertices.insert(frame.vertices.end(), b.vertices.begin(), b.vertices.end());
        for (auto f : b.faces) frame.faces.push_back({f[0] + base, f[1] + base, f[2] + base});
    };
    add(0, 0, 30, 10);
    add(0, 20, 30, 10);
    add(0, 10, 10, 10);
    add(20, 10, 10, 10);
    SliceParams sp;
    sp.layer_height = 0.5;
    sp.first_layer_height = 0.5;
    const auto layers = slice_mesh(frame, sp);
    check(layers.size() == 2, "1 mm frame gives 2 layers of 0.5 mm");
    double total = 0;
    for (const auto &p : layers[0].polygons) total += signed_area(p);
    check(near(total, 800, 1e-6), "frame contours add up to 800 mm2 (outer minus hole)");
}

void test_gcode_round_trip() {
    TriangleMesh box = make_box(20, 20, 1);
    box.place_on_bed(128, 128);
    SliceParams sp;
    sp.layer_height = 0.2;
    sp.first_layer_height = 0.2;
    const auto layers = slice_mesh(box, sp);
    PrintParams pp;
    GcodeStats stats;
    const std::string g = write_gcode(layers, pp, stats);
    check(stats.layers == 5, "G-code has five layers");
    const double area = 3.14159265358979323846 * 0.875 * 0.875;
    const double expected_e = 5 * 80 * 0.42 * 0.2 / area;
    check(near(stats.filament_mm, expected_e, 1e-6), "filament length matches the walls");
    const GcodePreview p = read_gcode(g, 100000);
    check(p.layers.size() == 5, "reader finds the five layers");
    check(near(p.layers.front().z, 0.2, 1e-9) && near(p.layers.back().z, 1.0, 1e-9), "reader keeps layer heights");
    check(p.layers.front().features.count("Outer wall") == 1, "reader keeps the feature name");
    check(near(p.filament_mm, stats.filament_mm, 0.01), "reader takes the file's filament total");
    check(p.min_x >= 117.99 && p.max_x <= 138.01, "reader bounds stay on the model");
}

void test_gcode_reader_modes() {
    const std::string g =
        "G90\nM82\nG92 E0\n;TYPE:Perimeter\nG1 X0 Y0 Z0.3 F1200\nG1 X10 Y0 E1\nG1 X10 Y10 E2\n"
        "G91\nG1 X-10 E1\nG90\nG1 Z0.6\nG1 X0 Y0\nM83\n;TYPE:Infill\nG1 X5 Y5 E0.5\n";
    const GcodePreview p = read_gcode(g, 1000);
    check(p.layers.size() == 2, "absolute and relative moves give two layers");
    check(p.layers[0].features.at("Perimeter").size() == 12, "three perimeter segments on layer one");
    check(near(p.layers[1].extruded_mm, 0.5, 1e-9), "relative extrusion counted on layer two");
    check(p.layers[1].features.count("Infill") == 1, "TYPE comment sets the feature");
    const GcodePreview capped = read_gcode(g, 2);
    check(capped.truncated && capped.segments == 4, "segment cap keeps counting");
}

} // namespace

int main() {
    test_box_measures();
    test_place_on_bed();
    test_stl_round_trip();
    test_obj_reader();
    test_slice_box();
    test_slice_hole();
    test_gcode_round_trip();
    test_gcode_reader_modes();
    std::cout << (checks - failures) << " of " << checks << " checks passed\n";
    return failures == 0 ? 0 : 1;
}
