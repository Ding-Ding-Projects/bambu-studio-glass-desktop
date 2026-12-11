// bsg-cloud: loads Bambu Lab's closed network plugin (downloaded on the user's machine,
// never shipped with this program) and exposes sign-in over a line protocol on stdin/stdout.
//
// The function types mirror BambuStudio's src/slic3r/Utils/NetworkAgent.hpp (AGPL-3.0).
// std::string crosses the library boundary, so this program must use the same C++ runtime
// as the plugin: MSVC with the DLL runtime (/MD) on Windows, libstdc++ on Linux.
//
// Telemetry: tracking is switched off and its files removed right after the agent starts,
// and no tracking call is ever made.
//
// Commands, one per line:
//   load <plugin_dir>
//   init <config_dir>\t<log_dir>\t<cert_dir>\t<country_code>
//   status
//   change_user <json from the sign-in page>
//   logout
//   quit
// SPDX-License-Identifier: AGPL-3.0-or-later

#include "json.hpp"

#include <cstdio>
#include <iostream>
#include <string>
#include <vector>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#else
#include <dlfcn.h>
#endif

namespace {

typedef bool (*func_check_debug_consistent)(bool is_debug);
typedef std::string (*func_get_version)(void);
typedef void *(*func_create_agent)(std::string log_dir);
typedef int (*func_destroy_agent)(void *agent);
typedef int (*func_init_log)(void *agent);
typedef int (*func_set_config_dir)(void *agent, std::string config_dir);
typedef int (*func_set_cert_file)(void *agent, std::string folder, std::string filename);
typedef int (*func_set_country_code)(void *agent, std::string country_code);
typedef int (*func_start)(void *agent);
typedef int (*func_change_user)(void *agent, std::string user_info);
typedef bool (*func_is_user_login)(void *agent);
typedef int (*func_user_logout)(void *agent, bool request);
typedef std::string (*func_get_user_name)(void *agent);
typedef std::string (*func_get_user_nickanme)(void *agent);
typedef std::string (*func_get_bambulab_host)(void *agent);
typedef int (*func_track_enable)(void *agent, bool enable);
typedef int (*func_track_remove_files)(void *agent);

#ifdef _WIN32
using Module = HMODULE;
std::wstring widen(const std::string &s) {
    if (s.empty()) return {};
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
    std::wstring w(size_t(n), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), w.data(), n);
    return w;
}
Module open_lib(const std::string &dir) {
    std::wstring path = widen(dir + "\\bambu_networking.dll");
    // Let the plugin find its own dependencies next to it.
    return LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
}
void *sym(Module m, const char *name) { return reinterpret_cast<void *>(GetProcAddress(m, name)); }
std::string last_error() { return "Windows error " + std::to_string(GetLastError()); }
#else
using Module = void *;
Module open_lib(const std::string &dir) {
    std::string path = dir + "/libbambu_networking.so";
    return dlopen(path.c_str(), RTLD_LAZY | RTLD_LOCAL);
}
void *sym(Module m, const char *name) { return dlsym(m, name); }
std::string last_error() { const char *e = dlerror(); return e ? e : "unknown error"; }
#endif

struct Plugin {
    Module module = nullptr;
    void *agent = nullptr;
    func_check_debug_consistent check_debug_consistent = nullptr;
    func_get_version get_version = nullptr;
    func_create_agent create_agent = nullptr;
    func_destroy_agent destroy_agent = nullptr;
    func_init_log init_log = nullptr;
    func_set_config_dir set_config_dir = nullptr;
    func_set_cert_file set_cert_file = nullptr;
    func_set_country_code set_country_code = nullptr;
    func_start start = nullptr;
    func_change_user change_user = nullptr;
    func_is_user_login is_user_login = nullptr;
    func_user_logout user_logout = nullptr;
    func_get_user_name get_user_name = nullptr;
    func_get_user_nickanme get_user_nickname = nullptr;
    func_get_bambulab_host get_bambulab_host = nullptr;
    func_track_enable track_enable = nullptr;
    func_track_remove_files track_remove_files = nullptr;
};

template <typename T> void bind(Plugin &p, T &slot, const char *name) { slot = reinterpret_cast<T>(sym(p.module, name)); }

void reply_error(const std::string &cmd, const std::string &msg) {
    bsg::Json j;
    j.begin_object().key("ok").value(false).key("cmd").value(cmd).key("error").value(msg).end_object();
    std::cout << j.str() << std::endl;
}

void reply_ok(const std::string &cmd, bsg::Json *extra = nullptr) {
    (void)extra;
    bsg::Json j;
    j.begin_object().key("ok").value(true).key("cmd").value(cmd).end_object();
    std::cout << j.str() << std::endl;
}

std::vector<std::string> split_tabs(const std::string &s) {
    std::vector<std::string> out;
    std::string cur;
    for (char c : s) {
        if (c == '\t') { out.push_back(cur); cur.clear(); } else cur += c;
    }
    out.push_back(cur);
    return out;
}

} // namespace

int main() {
    std::ios::sync_with_stdio(false);
    Plugin p;
    std::string line;
    {
        bsg::Json j;
        j.begin_object().key("ok").value(true).key("cmd").value("hello").key("protocol").value(1).end_object();
        std::cout << j.str() << std::endl;
    }
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        const auto sp = line.find(' ');
        const std::string cmd = line.substr(0, sp);
        const std::string arg = sp == std::string::npos ? std::string() : line.substr(sp + 1);
        try {
            if (cmd == "quit") break;
            if (cmd == "load") {
                if (p.module) { reply_error(cmd, "already loaded"); continue; }
                p.module = open_lib(arg);
                if (!p.module) { reply_error(cmd, "could not load the plugin: " + last_error()); continue; }
                bind(p, p.check_debug_consistent, "bambu_network_check_debug_consistent");
                bind(p, p.get_version, "bambu_network_get_version");
                bind(p, p.create_agent, "bambu_network_create_agent");
                bind(p, p.destroy_agent, "bambu_network_destroy_agent");
                bind(p, p.init_log, "bambu_network_init_log");
                bind(p, p.set_config_dir, "bambu_network_set_config_dir");
                bind(p, p.set_cert_file, "bambu_network_set_cert_file");
                bind(p, p.set_country_code, "bambu_network_set_country_code");
                bind(p, p.start, "bambu_network_start");
                bind(p, p.change_user, "bambu_network_change_user");
                bind(p, p.is_user_login, "bambu_network_is_user_login");
                bind(p, p.user_logout, "bambu_network_user_logout");
                bind(p, p.get_user_name, "bambu_network_get_user_name");
                bind(p, p.get_user_nickname, "bambu_network_get_user_nickanme");
                bind(p, p.get_bambulab_host, "bambu_network_get_bambulab_host");
                bind(p, p.track_enable, "bambu_network_track_enable");
                bind(p, p.track_remove_files, "bambu_network_track_remove_files");
                if (!p.create_agent || !p.get_version || !p.change_user || !p.is_user_login || !p.get_bambulab_host) {
                    reply_error(cmd, "the plugin is missing functions this program needs");
                    continue;
                }
                if (p.check_debug_consistent && !p.check_debug_consistent(false)) {
                    reply_error(cmd, "the plugin build does not match a release build");
                    continue;
                }
                bsg::Json j;
                j.begin_object().key("ok").value(true).key("cmd").value(cmd).key("version").value(p.get_version()).end_object();
                std::cout << j.str() << std::endl;
            } else if (cmd == "init") {
                if (!p.module) { reply_error(cmd, "load the plugin first"); continue; }
                if (p.agent) { reply_error(cmd, "already started"); continue; }
                auto parts = split_tabs(arg);
                if (parts.size() != 4) { reply_error(cmd, "init needs config_dir, log_dir, cert_dir and country_code"); continue; }
                p.agent = p.create_agent(parts[1]);
                if (!p.agent) { reply_error(cmd, "the plugin could not start"); continue; }
                if (p.init_log) p.init_log(p.agent);
                if (p.set_config_dir) p.set_config_dir(p.agent, parts[0]);
                if (p.set_cert_file) p.set_cert_file(p.agent, parts[2], "slicer_base64.cer");
                if (p.set_country_code) p.set_country_code(p.agent, parts[3]);
                if (p.start) p.start(p.agent);
                // No user experience tracking, ever.
                if (p.track_enable) p.track_enable(p.agent, false);
                if (p.track_remove_files) p.track_remove_files(p.agent);
                reply_ok(cmd);
            } else if (cmd == "status") {
                if (!p.agent) { reply_error(cmd, "not started"); continue; }
                const bool in = p.is_user_login(p.agent);
                bsg::Json j;
                j.begin_object().key("ok").value(true).key("cmd").value(cmd)
                    .key("signedIn").value(in)
                    .key("host").value(p.get_bambulab_host(p.agent))
                    .key("version").value(p.get_version());
                if (in && p.get_user_nickname) j.key("name").value(p.get_user_nickname(p.agent));
                else if (in && p.get_user_name) j.key("name").value(p.get_user_name(p.agent));
                j.end_object();
                std::cout << j.str() << std::endl;
            } else if (cmd == "change_user") {
                if (!p.agent) { reply_error(cmd, "not started"); continue; }
                const int rc = p.change_user(p.agent, arg);
                bsg::Json j;
                j.begin_object().key("ok").value(rc == 0).key("cmd").value(cmd).key("code").value(rc)
                    .key("signedIn").value(p.is_user_login(p.agent)).end_object();
                std::cout << j.str() << std::endl;
            } else if (cmd == "logout") {
                if (!p.agent || !p.user_logout) { reply_error(cmd, "not started"); continue; }
                p.user_logout(p.agent, true);
                reply_ok(cmd);
            } else {
                reply_error(cmd, "unknown command");
            }
        } catch (const std::exception &e) {
            reply_error(cmd, std::string("the plugin failed: ") + e.what());
        } catch (...) {
            reply_error(cmd, "the plugin failed");
        }
    }
    if (p.agent && p.destroy_agent) p.destroy_agent(p.agent);
    return 0;
}
