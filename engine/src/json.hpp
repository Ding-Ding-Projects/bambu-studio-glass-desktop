// A small JSON writer for the engine's command output.
// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once

#include <cmath>
#include <cstdio>
#include <string>

namespace bsg {

class Json {
public:
    Json &begin_object() { sep(); out_ += '{'; first_ = true; return *this; }
    Json &end_object() { out_ += '}'; first_ = false; return *this; }
    Json &begin_array() { sep(); out_ += '['; first_ = true; return *this; }
    Json &end_array() { out_ += ']'; first_ = false; return *this; }
    Json &key(const std::string &k) { sep(); str_raw(k); out_ += ':'; first_ = true; return *this; }
    Json &value(const std::string &v) { sep(); str_raw(v); return *this; }
    Json &value(const char *v) { return value(std::string(v)); }
    Json &value(bool v) { sep(); out_ += v ? "true" : "false"; return *this; }
    Json &value(double v, int decimals = 4) {
        sep();
        if (!std::isfinite(v)) { out_ += "null"; return *this; }
        char buf[64];
        std::snprintf(buf, sizeof(buf), "%.*f", decimals, v);
        std::string s(buf);
        if (s.find('.') != std::string::npos) {
            while (s.back() == '0') s.pop_back();
            if (s.back() == '.') s.pop_back();
        }
        if (s == "-0") s = "0";
        out_ += s;
        return *this;
    }
    // A coordinate that has to read back as the same float: rounded to a fixed number of
    // decimals, a face just under a slicing plane lands on it and gains a layer.
    Json &exact(double v) {
        sep();
        if (!std::isfinite(v)) { out_ += "null"; return *this; }
        char buf[32];
        std::snprintf(buf, sizeof(buf), "%.12g", v);
        out_ += buf;
        return *this;
    }
    Json &value(long long v) { sep(); out_ += std::to_string(v); return *this; }
    Json &value(std::size_t v) { sep(); out_ += std::to_string(v); return *this; }
    Json &value(int v) { sep(); out_ += std::to_string(v); return *this; }
    const std::string &str() const { return out_; }

private:
    void sep() {
        if (!first_) out_ += ',';
        first_ = false;
    }
    void str_raw(const std::string &s) {
        out_ += '"';
        for (unsigned char c : s) {
            switch (c) {
            case '"': out_ += "\\\""; break;
            case '\\': out_ += "\\\\"; break;
            case '\n': out_ += "\\n"; break;
            case '\r': out_ += "\\r"; break;
            case '\t': out_ += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out_ += buf;
                } else {
                    out_ += char(c);
                }
            }
        }
        out_ += '"';
    }
    std::string out_;
    bool first_ = true;
};

} // namespace bsg
