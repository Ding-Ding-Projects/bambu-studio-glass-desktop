// bsg-cloud: loads Bambu Lab's closed network plugin (downloaded on the user's machine,
// never shipped with this program) and exposes sign-in and printing over a line protocol on
// stdin/stdout.
//
// The function types mirror BambuStudio's src/slic3r/Utils/NetworkAgent.hpp (AGPL-3.0).
// std::string crosses the library boundary, so this program must use the same C++ runtime
// as the plugin: MSVC with the DLL runtime (/MD) on Windows, libstdc++ on Linux.
//
// Telemetry: tracking is switched off and its files removed right after the agent starts,
// and no tracking call is ever made.
//
// Printing goes through the plugin the same way Bambu Studio's PrintJob does it: connect to the
// printer over the local network, then hand the plugin a PrintParams and one of its start calls.
//
// Commands, one per line:
//   load <plugin_dir>
//   init <config_dir>\t<log_dir>\t<cert_dir>\t<country_code>
//   status
//   change_user <json from the sign-in page>
//   logout
//   connect_printer <flat json: dev_id, dev_ip, password, use_ssl, wait_ms>
//   disconnect_printer
//   print <flat json: route plus every PrintParams field>
//   quit
// While a print runs, progress lines {"event":"print_progress",...} are written before its reply.
// SPDX-License-Identifier: AGPL-3.0-or-later

#include "json.hpp"
#include "print_json.hpp"
#include "print_params.hpp"

#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <iostream>
#include <mutex>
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
// Printing, with the exact signatures of BambuStudio src/slic3r/Utils/NetworkAgent.hpp.
typedef int (*func_set_on_local_connect_fn)(void *agent, BBL::OnLocalConnectedFn fn);
typedef int (*func_connect_printer)(void *agent, std::string dev_id, std::string dev_ip, std::string username, std::string password, bool use_ssl);
typedef int (*func_disconnect_printer)(void *agent);
typedef int (*func_start_print)(void *agent, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn cancel_fn, BBL::OnWaitFn wait_fn);
typedef int (*func_start_local_print_with_record)(void *agent, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn cancel_fn, BBL::OnWaitFn wait_fn);
typedef int (*func_start_send_gcode_to_sdcard)(void *agent, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn cancel_fn, BBL::OnWaitFn wait_fn);
typedef int (*func_start_local_print)(void *agent, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn cancel_fn);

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
std::string narrow_acp(const std::wstring &w, bool &lossy) {
    BOOL used = FALSE;
    int n = WideCharToMultiByte(CP_ACP, WC_NO_BEST_FIT_CHARS, w.data(), int(w.size()), nullptr, 0, nullptr, &used);
    std::string out(size_t(n), '\0');
    WideCharToMultiByte(CP_ACP, WC_NO_BEST_FIT_CHARS, w.data(), int(w.size()), out.data(), n, nullptr, &used);
    lossy = used != FALSE;
    return out;
}
// Bambu Studio hands the plugin file names from boost::filesystem::path::string(), which on
// Windows is the ANSI code page, not UTF-8. Do the same; a name the code page cannot hold uses
// the short (8.3) form of the path instead.
std::string plugin_path(const std::string &utf8) {
    if (utf8.empty()) return utf8;
    const std::wstring w = widen(utf8);
    bool lossy = false;
    std::string out = narrow_acp(w, lossy);
    if (!lossy) return out;
    std::wstring shortw(MAX_PATH, L'\0');
    DWORD n = GetShortPathNameW(w.c_str(), shortw.data(), DWORD(shortw.size()));
    if (n == 0 || n >= shortw.size()) return out;
    shortw.resize(n);
    return narrow_acp(shortw, lossy);
}
#else
std::string plugin_path(const std::string &utf8) { return utf8; }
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
    func_set_on_local_connect_fn set_on_local_connect_fn = nullptr;
    func_connect_printer connect_printer = nullptr;
    func_disconnect_printer disconnect_printer = nullptr;
    func_start_print start_print = nullptr;
    func_start_local_print_with_record start_local_print_with_record = nullptr;
    func_start_send_gcode_to_sdcard start_send_gcode_to_sdcard = nullptr;
    func_start_local_print start_local_print = nullptr;
};

template <typename T> void bind(Plugin &p, T &slot, const char *name) { slot = reinterpret_cast<T>(sym(p.module, name)); }

// Plugin callbacks arrive on the plugin's own threads, so every line is written under one lock.
std::mutex g_out_mutex;
void write_line(const std::string &line) {
    std::lock_guard<std::mutex> lock(g_out_mutex);
    std::cout << line << std::endl;
}

// The latest local connection report from OnLocalConnectedFn.
struct LocalConnect {
    std::mutex mutex;
    std::condition_variable cv;
    std::string dev_id;
    int status = -1;
    std::string msg;
    unsigned long long reports = 0;
};
LocalConnect g_local;

void reply_error(const std::string &cmd, const std::string &msg) {
    bsg::Json j;
    j.begin_object().key("ok").value(false).key("cmd").value(cmd).key("error").value(msg).end_object();
    write_line(j.str());
}

void reply_ok(const std::string &cmd) {
    bsg::Json j;
    j.begin_object().key("ok").value(true).key("cmd").value(cmd).end_object();
    write_line(j.str());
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

// Connects the plugin to a printer on the local network, as MachineObject::connect does in
// Bambu Studio (user "bblp", the access code as password), and waits for the plugin's report.
void handle_connect(Plugin &p, const std::string &cmd, const std::string &arg) {
    if (!p.agent) { reply_error(cmd, "not started"); return; }
    if (!p.connect_printer || !p.set_on_local_connect_fn) { reply_error(cmd, "the plugin cannot connect to a printer"); return; }
    const bsg::FlatObject o = bsg::parse_flat_object(arg);
    const std::string dev_id = bsg::flat_string(o, "dev_id");
    const std::string dev_ip = bsg::flat_string(o, "dev_ip");
    const std::string password = bsg::flat_string(o, "password");
    const bool use_ssl = bsg::flat_bool(o, "use_ssl", true);
    const int wait_ms = bsg::flat_int(o, "wait_ms", 15000);
    if (dev_id.empty() || dev_ip.empty() || password.empty()) { reply_error(cmd, "connect_printer needs dev_id, dev_ip and password"); return; }
    unsigned long long before;
    { std::lock_guard<std::mutex> lock(g_local.mutex); before = g_local.reports; }
    const int rc = p.connect_printer(p.agent, dev_id, dev_ip, "bblp", password, use_ssl);
    int status = -1;
    std::string msg;
    if (rc == 0) {
        std::unique_lock<std::mutex> lock(g_local.mutex);
        const bool reported = g_local.cv.wait_for(lock, std::chrono::milliseconds(wait_ms), [&] {
            return g_local.reports != before && g_local.dev_id == dev_id;
        });
        if (reported) { status = g_local.status; msg = g_local.msg; }
    }
    bsg::Json j;
    j.begin_object().key("ok").value(rc == 0 && status == BBL::ConnectStatusOk).key("cmd").value(cmd)
        .key("code").value(rc).key("status").value(status).key("message").value(msg).end_object();
    write_line(j.str());
}

// Starts a print through the plugin with one of the calls Bambu Studio's PrintJob uses.
//   route "local":  start_local_print (a printer reached over the local network)
//   route "record": start_local_print_with_record
//   route "cloud":  start_print (a printer bound to the signed-in account)
//   route "verify": start_send_gcode_to_sdcard (PrintJob's access check before a LAN print)
void handle_print(Plugin &p, const std::string &cmd, const std::string &arg) {
    if (!p.agent) { reply_error(cmd, "not started"); return; }
    const bsg::FlatObject o = bsg::parse_flat_object(arg);
    const std::string route = bsg::flat_string(o, "route");
    BBL::PrintParams params = bsg::params_from_flat(o);
    params.filename = plugin_path(params.filename);
    params.config_filename = plugin_path(params.config_filename);
    BBL::OnUpdateStatusFn update_fn = [route](int stage, int code, std::string info) {
        bsg::Json j;
        j.begin_object().key("event").value("print_progress").key("route").value(route)
            .key("stage").value(stage).key("code").value(code).key("info").value(info).end_object();
        write_line(j.str());
    };
    BBL::WasCancelledFn cancel_fn = []() { return false; };
    BBL::OnWaitFn wait_fn = [](int, std::string) { return true; };
    int rc;
    if (route == "local") {
        if (!p.start_local_print) { reply_error(cmd, "the plugin has no start_local_print"); return; }
        rc = p.start_local_print(p.agent, params, update_fn, cancel_fn);
    } else if (route == "record") {
        if (!p.start_local_print_with_record) { reply_error(cmd, "the plugin has no start_local_print_with_record"); return; }
        rc = p.start_local_print_with_record(p.agent, params, update_fn, cancel_fn, wait_fn);
    } else if (route == "cloud") {
        if (!p.start_print) { reply_error(cmd, "the plugin has no start_print"); return; }
        rc = p.start_print(p.agent, params, update_fn, cancel_fn, wait_fn);
    } else if (route == "verify") {
        if (!p.start_send_gcode_to_sdcard) { reply_error(cmd, "the plugin has no start_send_gcode_to_sdcard"); return; }
        // PrintJob passes no callbacks for the access check.
        rc = p.start_send_gcode_to_sdcard(p.agent, params, nullptr, nullptr, nullptr);
    } else {
        reply_error(cmd, "unknown print route");
        return;
    }
    bsg::Json j;
    j.begin_object().key("ok").value(rc == 0).key("cmd").value(cmd).key("route").value(route).key("code").value(rc).end_object();
    write_line(j.str());
}

} // namespace

int main() {
    std::ios::sync_with_stdio(false);
    Plugin p;
    std::string line;
    {
        bsg::Json j;
        j.begin_object().key("ok").value(true).key("cmd").value("hello").key("protocol").value(2).end_object();
        write_line(j.str());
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
                bind(p, p.set_on_local_connect_fn, "bambu_network_set_on_local_connect_fn");
                bind(p, p.connect_printer, "bambu_network_connect_printer");
                bind(p, p.disconnect_printer, "bambu_network_disconnect_printer");
                bind(p, p.start_print, "bambu_network_start_print");
                bind(p, p.start_local_print_with_record, "bambu_network_start_local_print_with_record");
                bind(p, p.start_send_gcode_to_sdcard, "bambu_network_start_send_gcode_to_sdcard");
                bind(p, p.start_local_print, "bambu_network_start_local_print");
                if (!p.create_agent || !p.get_version || !p.change_user || !p.is_user_login || !p.get_bambulab_host) {
                    reply_error(cmd, "the plugin is missing functions this program needs");
                    continue;
                }
                if (p.check_debug_consistent && !p.check_debug_consistent(false)) {
                    reply_error(cmd, "the plugin build does not match a release build");
                    continue;
                }
                bsg::Json j;
                j.begin_object().key("ok").value(true).key("cmd").value(cmd).key("version").value(p.get_version())
                    .key("print").begin_object()
                        .key("connect").value(p.connect_printer != nullptr && p.set_on_local_connect_fn != nullptr)
                        .key("local").value(p.start_local_print != nullptr)
                        .key("record").value(p.start_local_print_with_record != nullptr)
                        .key("cloud").value(p.start_print != nullptr)
                        .key("verify").value(p.start_send_gcode_to_sdcard != nullptr)
                    .end_object().end_object();
                write_line(j.str());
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
                // Local connection reports, as GUI_App registers them before printing over LAN.
                if (p.set_on_local_connect_fn) {
                    p.set_on_local_connect_fn(p.agent, [](int status, std::string dev_id, std::string msg) {
                        std::lock_guard<std::mutex> lock(g_local.mutex);
                        g_local.dev_id = dev_id;
                        g_local.status = status;
                        g_local.msg = msg;
                        ++g_local.reports;
                        g_local.cv.notify_all();
                    });
                }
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
                write_line(j.str());
            } else if (cmd == "change_user") {
                if (!p.agent) { reply_error(cmd, "not started"); continue; }
                const int rc = p.change_user(p.agent, arg);
                bsg::Json j;
                j.begin_object().key("ok").value(rc == 0).key("cmd").value(cmd).key("code").value(rc)
                    .key("signedIn").value(p.is_user_login(p.agent)).end_object();
                write_line(j.str());
            } else if (cmd == "logout") {
                if (!p.agent || !p.user_logout) { reply_error(cmd, "not started"); continue; }
                p.user_logout(p.agent, true);
                reply_ok(cmd);
            } else if (cmd == "connect_printer") {
                handle_connect(p, cmd, arg);
            } else if (cmd == "disconnect_printer") {
                if (!p.agent || !p.disconnect_printer) { reply_error(cmd, "not started"); continue; }
                p.disconnect_printer(p.agent);
                reply_ok(cmd);
            } else if (cmd == "print") {
                handle_print(p, cmd, arg);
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
