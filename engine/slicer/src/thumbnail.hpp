// SPDX-License-Identifier: AGPL-3.0-only
//
// The plate pictures Bambu Studio puts in a print file, drawn without OpenGL.
//
// Bambu Studio draws them with its 3D canvas (Plater::priv::generate_thumbnail and
// GLCanvas3D::render_thumbnail_internal): plate_N.png and plate_no_light_N.png from the Iso_3
// camera fitted to the objects, top_N.png and pick_N.png from straight above the whole plate.
// pick_N.png colours each object by its label id so a printer can map a touch on its screen
// to the object to skip. This is a small software rasteriser with the same cameras, the same
// light directions (shaders gouraud_light) and the same bottom-up row order as glReadPixels.

#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

#include "libslic3r/libslic3r.h"
#include "libslic3r/BoundingBox.hpp"
#include "libslic3r/Model.hpp"
#include "libslic3r/PrintConfig.hpp"
#include "libslic3r/GCode/ThumbnailData.hpp"

namespace bsg_thumb {

using namespace Slic3r;

struct Tri {
    Vec3d p[3];
    std::array<double, 3> rgb;
    uint32_t pick = 0;
};

enum class View { Iso3, TopPlate };
enum class Shade { Lit, Flat, Pick };

inline std::array<double, 3> parse_colour(const std::string &hex)
{
    std::array<double, 3> c{0.9, 0.9, 0.9};
    if (hex.size() >= 7 && hex[0] == '#') {
        for (int i = 0; i < 3; ++i) {
            const std::string part = hex.substr(1 + 2 * i, 2);
            char *end = nullptr;
            const long v = std::strtol(part.c_str(), &end, 16);
            if (end && *end == '\0') c[i] = v / 255.0;
        }
    }
    return c;
}

// The printable parts of every printable instance, coloured by Ink, painted areas included.
inline std::vector<Tri> collect(const Model &model, const DynamicPrintConfig &config)
{
    std::vector<Tri> out;
    const auto *colours = config.option<ConfigOptionStrings>("filament_colour");
    auto colour_of = [&](int ink) {
        return colours && ink >= 1 && ink <= (int) colours->values.size() ? parse_colour(colours->values[ink - 1]) : parse_colour("#FFFFFF");
    };
    const int inks = colours ? (int) colours->values.size() : 1;
    for (const ModelObject *object : model.objects)
        for (const ModelInstance *instance : object->instances) {
            if (!instance->printable) continue;
            const uint32_t pick = (uint32_t) instance->get_labeled_id();
            for (const ModelVolume *volume : object->volumes) {
                if (!volume->is_model_part()) continue;
                const Transform3d matrix = instance->get_matrix() * volume->get_matrix();
                auto add = [&](const indexed_triangle_set &its, const std::array<double, 3> &rgb) {
                    for (const auto &f : its.indices) {
                        Tri t;
                        for (int k = 0; k < 3; ++k) t.p[k] = matrix * its.vertices[f[k]].cast<double>();
                        t.rgb = rgb;
                        t.pick = pick;
                        out.push_back(t);
                    }
                };
                const int ink = volume->extruder_id();
                if (volume->mmu_segmentation_facets.empty()) {
                    add(volume->mesh().its, colour_of(ink));
                    continue;
                }
                add(volume->mmu_segmentation_facets.get_facets_strict(*volume, EnforcerBlockerType::NONE), colour_of(ink));
                for (int state = 1; state <= std::min(inks, (int) EnforcerBlockerType::ExtruderMax); ++state)
                    add(volume->mmu_segmentation_facets.get_facets_strict(*volume, EnforcerBlockerType(state)), colour_of(state));
            }
        }
    return out;
}

// The plate as Bambu Studio's thumbnail camera sees it: the printable area and height.
inline BoundingBoxf3 plate_box(const DynamicPrintConfig &config)
{
    BoundingBoxf3 box;
    if (const auto *area = config.option<ConfigOptionPoints>("printable_area"))
        for (const Vec2d &p : area->values) box.merge(Vec3d(p.x(), p.y(), 0.0));
    double height = 250.0;
    if (const auto *h = config.option<ConfigOptionFloat>("printable_height")) height = h->value;
    if (!box.defined) box = BoundingBoxf3(Vec3d(0, 0, 0), Vec3d(256, 256, 0));
    box.max.z() = height;
    return box;
}

inline ThumbnailData render(const std::vector<Tri> &tris, const BoundingBoxf3 &plate, unsigned int width, unsigned int height,
                            View view, Shade shade)
{
    ThumbnailData out;
    out.set(width, height);
    std::fill(out.pixels.begin(), out.pixels.end(), 0);
    if (tris.empty() || width == 0 || height == 0) return out;

    // Camera rotation (Camera::set_iso_orientation for Iso_3; look_at from +Z with +Y up for the top).
    Eigen::Matrix3d rot;
    if (view == View::Iso3)
        rot = (Eigen::AngleAxisd(-M_PI / 4.0, Vec3d::UnitX()) * Eigen::AngleAxisd(315.0 * M_PI / 180.0, Vec3d::UnitZ())).toRotationMatrix();
    else
        rot = Eigen::Matrix3d::Identity();

    // What the camera fits: the objects with 10% around them and 20% above and below
    // (render_thumbnail_internal), or the whole plate from above.
    double cx, cy, zoom;
    if (view == View::Iso3) {
        BoundingBoxf3 box;
        for (const Tri &t : tris)
            for (const Vec3d &p : t.p) box.merge(p);
        box.min.z() = 0.0;
        const Vec3d size = box.size();
        box.min -= Vec3d(size.x() * 0.1, size.y() * 0.1, size.z() * 0.2);
        box.max += Vec3d(size.x() * 0.1, size.y() * 0.1, size.z() * 0.2);
        double minx = 1e30, maxx = -1e30, miny = 1e30, maxy = -1e30;
        for (int i = 0; i < 8; ++i) {
            const Vec3d c((i & 1) ? box.max.x() : box.min.x(), (i & 2) ? box.max.y() : box.min.y(), (i & 4) ? box.max.z() : box.min.z());
            const Vec3d v = rot * c;
            minx = std::min(minx, v.x()); maxx = std::max(maxx, v.x());
            miny = std::min(miny, v.y()); maxy = std::max(maxy, v.y());
        }
        cx = (minx + maxx) / 2.0;
        cy = (miny + maxy) / 2.0;
        // Camera::zoom_to_box leaves a small margin (margin factor 1.025).
        zoom = std::min(width / std::max(maxx - minx, 1e-6), height / std::max(maxy - miny, 1e-6)) / 1.025;
    } else {
        cx = (plate.min.x() + plate.max.x()) / 2.0;
        cy = (plate.min.y() + plate.max.y()) / 2.0;
        zoom = std::min(width / std::max(plate.size().x(), 1e-6), height / std::max(plate.size().y(), 1e-6));
    }

    // Lit pictures are drawn at twice the size and averaged down, like the multisampling Bambu Studio asks for.
    const int ss = shade == Shade::Lit ? 2 : 1;
    const int W = (int) width * ss, H = (int) height * ss;
    std::vector<double> depth((size_t) W * H, -1e30);
    std::vector<std::array<double, 4>> colour((size_t) W * H, {0, 0, 0, 0});

    // gouraud_light: two lights in eye space, ambient 0.3.
    const Vec3d top_dir(-0.4574957, 0.4574957, 0.7624929), front_dir(0.6985074, 0.1397015, 0.6985074);
    for (const Tri &t : tris) {
        Vec3d v[3];
        double sx[3], sy[3];
        for (int k = 0; k < 3; ++k) {
            v[k] = rot * t.p[k];
            sx[k] = (v[k].x() - cx) * zoom * ss + W / 2.0;
            sy[k] = (v[k].y() - cy) * zoom * ss + H / 2.0;  // bottom-up rows, as glReadPixels gives them
        }
        Vec3d n = (v[1] - v[0]).cross(v[2] - v[0]);
        if (n.squaredNorm() <= 0) continue;
        n.normalize();
        std::array<double, 4> rgba;
        if (shade == Shade::Pick) {
            rgba = {double(t.pick & 0xFF), double((t.pick >> 8) & 0xFF), double((t.pick >> 16) & 0xFF), 255.0};
        } else {
            double light = 1.0;
            if (shade == Shade::Lit) {
                const Vec3d nn = n.z() < 0 ? Vec3d(-n) : n;  // both sides lit, as with culling off
                light = 0.3 + std::max(nn.dot(top_dir), 0.0) * 0.48 + std::max(nn.dot(front_dir), 0.0) * 0.18;
            }
            rgba = {std::min(1.0, t.rgb[0] * light) * 255.0, std::min(1.0, t.rgb[1] * light) * 255.0, std::min(1.0, t.rgb[2] * light) * 255.0, 255.0};
        }
        const double area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
        if (std::abs(area) < 1e-12) continue;
        const int x0 = std::max(0, (int) std::floor(std::min({sx[0], sx[1], sx[2]})));
        const int x1 = std::min(W - 1, (int) std::ceil(std::max({sx[0], sx[1], sx[2]})));
        const int y0 = std::max(0, (int) std::floor(std::min({sy[0], sy[1], sy[2]})));
        const int y1 = std::min(H - 1, (int) std::ceil(std::max({sy[0], sy[1], sy[2]})));
        for (int y = y0; y <= y1; ++y)
            for (int x = x0; x <= x1; ++x) {
                const double px = x + 0.5, py = y + 0.5;
                const double w0 = ((sx[1] - px) * (sy[2] - py) - (sx[2] - px) * (sy[1] - py)) / area;
                const double w1 = ((sx[2] - px) * (sy[0] - py) - (sx[0] - px) * (sy[2] - py)) / area;
                const double w2 = 1.0 - w0 - w1;
                if (w0 < 0 || w1 < 0 || w2 < 0) continue;
                const double z = w0 * v[0].z() + w1 * v[1].z() + w2 * v[2].z();  // larger is nearer the camera
                const size_t i = (size_t) y * W + x;
                if (z <= depth[i]) continue;
                depth[i] = z;
                colour[i] = rgba;
            }
    }

    for (unsigned int y = 0; y < height; ++y)
        for (unsigned int x = 0; x < width; ++x) {
            double r = 0, g = 0, b = 0, a = 0;
            for (int dy = 0; dy < ss; ++dy)
                for (int dx = 0; dx < ss; ++dx) {
                    const auto &c = colour[(size_t) (y * ss + dy) * W + (x * ss + dx)];
                    const double alpha = c[3] / 255.0;
                    r += c[0] * alpha; g += c[1] * alpha; b += c[2] * alpha; a += c[3];
                }
            const double n = double(ss * ss);
            unsigned char *px = &out.pixels[((size_t) y * width + x) * 4];
            const double alpha = a / n;
            const double cover = alpha / 255.0;
            px[0] = (unsigned char) std::lround(cover > 0 ? r / n / cover : 0);
            px[1] = (unsigned char) std::lround(cover > 0 ? g / n / cover : 0);
            px[2] = (unsigned char) std::lround(cover > 0 ? b / n / cover : 0);
            px[3] = (unsigned char) std::lround(alpha);
        }
    return out;
}

} // namespace bsg_thumb
