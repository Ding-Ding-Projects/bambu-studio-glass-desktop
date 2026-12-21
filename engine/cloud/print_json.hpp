// Reads a print job from one flat JSON object (string, number and true/false values only) into
// the plugin's PrintParams, and writes PrintParams back out for tests. The JSON keys are the
// PrintParams field names, so what the app sends and what the plugin receives can be compared
// field by field.
// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once

#include "json.hpp"
#include "print_params.hpp"

#include <cstdlib>
#include <map>
#include <stdexcept>
#include <string>

namespace bsg {

struct FlatValue {
    enum Kind { String, Number, Bool } kind = String;
    std::string text;
    double number = 0;
    bool flag = false;
};

using FlatObject = std::map<std::string, FlatValue>;

namespace detail {

inline void skip_space(const std::string &s, size_t &i) {
    while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) ++i;
}

inline void put_utf8(std::string &out, unsigned cp) {
    if (cp < 0x80) out += char(cp);
    else if (cp < 0x800) { out += char(0xC0 | (cp >> 6)); out += char(0x80 | (cp & 0x3F)); }
    else if (cp < 0x10000) { out += char(0xE0 | (cp >> 12)); out += char(0x80 | ((cp >> 6) & 0x3F)); out += char(0x80 | (cp & 0x3F)); }
    else { out += char(0xF0 | (cp >> 18)); out += char(0x80 | ((cp >> 12) & 0x3F)); out += char(0x80 | ((cp >> 6) & 0x3F)); out += char(0x80 | (cp & 0x3F)); }
}

inline unsigned read_hex4(const std::string &s, size_t &i) {
    if (i + 4 > s.size()) throw std::runtime_error("bad escape");
    unsigned v = 0;
    for (int k = 0; k < 4; ++k) {
        const char c = s[i++];
        v <<= 4;
        if (c >= '0' && c <= '9') v |= unsigned(c - '0');
        else if (c >= 'a' && c <= 'f') v |= unsigned(c - 'a' + 10);
        else if (c >= 'A' && c <= 'F') v |= unsigned(c - 'A' + 10);
        else throw std::runtime_error("bad escape");
    }
    return v;
}

inline std::string read_string(const std::string &s, size_t &i) {
    if (i >= s.size() || s[i] != '"') throw std::runtime_error("expected a string");
    ++i;
    std::string out;
    while (i < s.size()) {
        const char c = s[i++];
        if (c == '"') return out;
        if (c != '\\') { out += c; continue; }
        if (i >= s.size()) break;
        const char e = s[i++];
        switch (e) {
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'u': {
            unsigned cp = read_hex4(s, i);
            if (cp >= 0xD800 && cp <= 0xDBFF && i + 1 < s.size() && s[i] == '\\' && s[i + 1] == 'u') {
                i += 2;
                const unsigned lo = read_hex4(s, i);
                cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
            }
            put_utf8(out, cp);
            break;
        }
        default: throw std::runtime_error("bad escape");
        }
    }
    throw std::runtime_error("unterminated string");
}

} // namespace detail

// Parses {"key": "text" | number | true | false, ...}. Nested values are refused.
inline FlatObject parse_flat_object(const std::string &s) {
    FlatObject out;
    size_t i = 0;
    detail::skip_space(s, i);
    if (i >= s.size() || s[i] != '{') throw std::runtime_error("expected an object");
    ++i;
    detail::skip_space(s, i);
    if (i < s.size() && s[i] == '}') return out;
    while (i < s.size()) {
        detail::skip_space(s, i);
        const std::string key = detail::read_string(s, i);
        detail::skip_space(s, i);
        if (i >= s.size() || s[i] != ':') throw std::runtime_error("expected a colon");
        ++i;
        detail::skip_space(s, i);
        FlatValue v;
        if (i < s.size() && s[i] == '"') { v.kind = FlatValue::String; v.text = detail::read_string(s, i); }
        else if (s.compare(i, 4, "true") == 0) { v.kind = FlatValue::Bool; v.flag = true; i += 4; }
        else if (s.compare(i, 5, "false") == 0) { v.kind = FlatValue::Bool; v.flag = false; i += 5; }
        else {
            const size_t start = i;
            while (i < s.size() && (s[i] == '-' || s[i] == '+' || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || (s[i] >= '0' && s[i] <= '9'))) ++i;
            if (start == i) throw std::runtime_error("unsupported value for " + key);
            v.kind = FlatValue::Number;
            v.text = s.substr(start, i - start);
            v.number = std::strtod(v.text.c_str(), nullptr);
        }
        out[key] = v;
        detail::skip_space(s, i);
        if (i < s.size() && s[i] == ',') { ++i; continue; }
        if (i < s.size() && s[i] == '}') return out;
        throw std::runtime_error("expected a comma or the end of the object");
    }
    throw std::runtime_error("unterminated object");
}

inline std::string flat_string(const FlatObject &o, const char *key, const std::string &fallback = std::string()) {
    auto it = o.find(key);
    return it != o.end() && it->second.kind == FlatValue::String ? it->second.text : fallback;
}
inline int flat_int(const FlatObject &o, const char *key, int fallback) {
    auto it = o.find(key);
    return it != o.end() && it->second.kind == FlatValue::Number ? int(it->second.number) : fallback;
}
inline bool flat_bool(const FlatObject &o, const char *key, bool fallback) {
    auto it = o.find(key);
    return it != o.end() && it->second.kind == FlatValue::Bool ? it->second.flag : fallback;
}

// Every PrintParams field is set, including the ones the plugin struct leaves uninitialised.
inline BBL::PrintParams params_from_flat(const FlatObject &o) {
    BBL::PrintParams p;
    p.dev_id = flat_string(o, "dev_id");
    p.task_name = flat_string(o, "task_name");
    p.project_name = flat_string(o, "project_name");
    p.preset_name = flat_string(o, "preset_name");
    p.filename = flat_string(o, "filename");
    p.config_filename = flat_string(o, "config_filename");
    p.plate_index = flat_int(o, "plate_index", 1);
    p.ftp_folder = flat_string(o, "ftp_folder");
    p.ftp_file = flat_string(o, "ftp_file");
    p.ftp_file_md5 = flat_string(o, "ftp_file_md5");
    p.nozzle_mapping = flat_string(o, "nozzle_mapping");
    p.ams_mapping = flat_string(o, "ams_mapping");
    p.ams_mapping2 = flat_string(o, "ams_mapping2");
    p.ams_mapping_info = flat_string(o, "ams_mapping_info");
    p.nozzles_info = flat_string(o, "nozzles_info");
    p.connection_type = flat_string(o, "connection_type");
    p.comments = flat_string(o, "comments");
    p.origin_profile_id = flat_int(o, "origin_profile_id", 0);
    p.stl_design_id = flat_int(o, "stl_design_id", 0);
    p.origin_model_id = flat_string(o, "origin_model_id");
    p.print_type = flat_string(o, "print_type");
    p.dst_file = flat_string(o, "dst_file");
    p.dev_name = flat_string(o, "dev_name");
    p.dev_ip = flat_string(o, "dev_ip");
    p.use_ssl_for_ftp = flat_bool(o, "use_ssl_for_ftp", true);
    p.use_ssl_for_mqtt = flat_bool(o, "use_ssl_for_mqtt", true);
    p.username = flat_string(o, "username", "bblp");
    p.password = flat_string(o, "password");
    p.task_bed_leveling = flat_bool(o, "task_bed_leveling", true);
    p.task_flow_cali = flat_bool(o, "task_flow_cali", false);
    p.task_vibration_cali = flat_bool(o, "task_vibration_cali", false);
    p.task_layer_inspect = flat_bool(o, "task_layer_inspect", true);
    p.task_record_timelapse = flat_bool(o, "task_record_timelapse", false);
    p.task_timelapse_use_internal = flat_bool(o, "task_timelapse_use_internal", false);
    p.task_use_ams = flat_bool(o, "task_use_ams", false);
    p.task_bed_type = flat_string(o, "task_bed_type", "auto");
    p.extra_options = flat_string(o, "extra_options");
    p.auto_bed_leveling = flat_int(o, "auto_bed_leveling", 0);
    p.auto_flow_cali = flat_int(o, "auto_flow_cali", 0);
    p.auto_offset_cali = flat_int(o, "auto_offset_cali", 0);
    p.extruder_cali_manual_mode = flat_int(o, "extruder_cali_manual_mode", -1);
    p.task_ext_change_assist = flat_bool(o, "task_ext_change_assist", false);
    p.try_emmc_print = flat_bool(o, "try_emmc_print", false);
    p.svc_context = flat_string(o, "svc_context");
    p.slicer_uid = flat_string(o, "slicer_uid");
    p.queue_plate_id = flat_string(o, "queue_plate_id");
    return p;
}

// For tests only: the fake plugin writes what it received. The password is never written; only
// whether one was given.
inline std::string params_to_json(const BBL::PrintParams &p) {
    Json j;
    j.begin_object()
        .key("dev_id").value(p.dev_id).key("task_name").value(p.task_name).key("project_name").value(p.project_name)
        .key("preset_name").value(p.preset_name).key("filename").value(p.filename).key("config_filename").value(p.config_filename)
        .key("plate_index").value(p.plate_index).key("ftp_folder").value(p.ftp_folder).key("ftp_file").value(p.ftp_file)
        .key("ftp_file_md5").value(p.ftp_file_md5).key("nozzle_mapping").value(p.nozzle_mapping).key("ams_mapping").value(p.ams_mapping)
        .key("ams_mapping2").value(p.ams_mapping2).key("ams_mapping_info").value(p.ams_mapping_info).key("nozzles_info").value(p.nozzles_info)
        .key("connection_type").value(p.connection_type).key("comments").value(p.comments).key("origin_profile_id").value(p.origin_profile_id)
        .key("stl_design_id").value(p.stl_design_id).key("origin_model_id").value(p.origin_model_id).key("print_type").value(p.print_type)
        .key("dst_file").value(p.dst_file).key("dev_name").value(p.dev_name).key("dev_ip").value(p.dev_ip)
        .key("use_ssl_for_ftp").value(p.use_ssl_for_ftp).key("use_ssl_for_mqtt").value(p.use_ssl_for_mqtt).key("username").value(p.username)
        .key("has_password").value(!p.password.empty())
        .key("task_bed_leveling").value(p.task_bed_leveling).key("task_flow_cali").value(p.task_flow_cali)
        .key("task_vibration_cali").value(p.task_vibration_cali).key("task_layer_inspect").value(p.task_layer_inspect)
        .key("task_record_timelapse").value(p.task_record_timelapse).key("task_timelapse_use_internal").value(p.task_timelapse_use_internal)
        .key("task_use_ams").value(p.task_use_ams).key("task_bed_type").value(p.task_bed_type).key("extra_options").value(p.extra_options)
        .key("auto_bed_leveling").value(p.auto_bed_leveling).key("auto_flow_cali").value(p.auto_flow_cali)
        .key("auto_offset_cali").value(p.auto_offset_cali).key("extruder_cali_manual_mode").value(p.extruder_cali_manual_mode)
        .key("task_ext_change_assist").value(p.task_ext_change_assist).key("try_emmc_print").value(p.try_emmc_print)
        .key("svc_context").value(p.svc_context).key("slicer_uid").value(p.slicer_uid).key("queue_plate_id").value(p.queue_plate_id)
        .end_object();
    return j.str();
}

} // namespace bsg
