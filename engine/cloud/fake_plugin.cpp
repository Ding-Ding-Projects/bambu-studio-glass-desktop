// A stand-in for Bambu's network plugin with the same exported functions, for tests only.
//
// Printing: connect_printer accepts any access code except "badcode1", and reports the result
// from another thread as the real plugin does. Every start call appends what it received to the
// file named by the BSG_FAKE_PRINT_LOG environment variable, one JSON object per line, so tests
// can check each PrintParams field. The access code itself is never written.
// SPDX-License-Identifier: AGPL-3.0-or-later
#if defined(_MSC_VER)
#pragma warning(disable : 4996)  // getenv in a test-only library
#endif
#include "print_json.hpp"
#include "print_params.hpp"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <mutex>
#include <string>
#include <thread>

#if defined(_WIN32)
#define EXPORT extern "C" __declspec(dllexport)
#else
#define EXPORT extern "C" __attribute__((visibility("default")))
#endif

namespace {
struct Agent {
    bool login = false;
    bool tracking = true;
    std::string name;
    std::string country;
    BBL::OnLocalConnectedFn on_local_connect;
    std::string connected_dev;
};

std::mutex g_log_mutex;
void log_call(const char *call, const BBL::PrintParams &p) {
    const char *path = std::getenv("BSG_FAKE_PRINT_LOG");
    if (!path || !*path) return;
    std::lock_guard<std::mutex> lock(g_log_mutex);
    std::ofstream out(path, std::ios::app | std::ios::binary);
    out << "{\"call\":\"" << call << "\",\"params\":" << bsg::params_to_json(p) << "}\n";
}

bool file_exists(const std::string &path) {
    std::ifstream f(path, std::ios::binary);
    return f.good();
}

// Reports the stages a real job goes through.
int run_job(Agent *a, const char *call, const BBL::PrintParams &p, const BBL::OnUpdateStatusFn &update) {
    log_call(call, p);
    if (a->connected_dev != p.dev_id && p.connection_type == "lan") return -4030;  // publish failed: not connected
    if (!file_exists(p.filename)) return -4020;                                    // upload failed
    if (update) {
        update(BBL::PrintingStageCreate, 0, "");
        update(BBL::PrintingStageUpload, 50, "50%");
        update(BBL::PrintingStageUpload, 100, "100%");
        update(BBL::PrintingStageSending, 0, "");
        update(BBL::PrintingStageFinished, 0, "3");
    }
    return 0;
}
} // namespace

EXPORT bool bambu_network_check_debug_consistent(bool) { return true; }
EXPORT std::string bambu_network_get_version() { return "00.00.00.01-fake"; }
EXPORT void *bambu_network_create_agent(std::string) { return new Agent(); }
EXPORT int bambu_network_destroy_agent(void *a) { delete static_cast<Agent *>(a); return 0; }
EXPORT int bambu_network_init_log(void *) { return 0; }
EXPORT int bambu_network_set_config_dir(void *, std::string) { return 0; }
EXPORT int bambu_network_set_cert_file(void *, std::string, std::string) { return 0; }
EXPORT int bambu_network_set_country_code(void *a, std::string c) { static_cast<Agent *>(a)->country = c; return 0; }
EXPORT int bambu_network_start(void *) { return 0; }
EXPORT int bambu_network_change_user(void *a, std::string info) {
    auto *ag = static_cast<Agent *>(a);
    if (info.find("\"user_login\"") == std::string::npos) return -1;
    ag->login = true;
    ag->name = "Test Maker";
    return 0;
}
EXPORT bool bambu_network_is_user_login(void *a) { return static_cast<Agent *>(a)->login; }
EXPORT int bambu_network_user_logout(void *a, bool) { static_cast<Agent *>(a)->login = false; return 0; }
EXPORT std::string bambu_network_get_user_nickanme(void *a) { return static_cast<Agent *>(a)->name; }
EXPORT std::string bambu_network_get_bambulab_host(void *a) {
    return static_cast<Agent *>(a)->country == "CN" ? "https://bambulab.cn" : "https://bambulab.com";
}
EXPORT int bambu_network_track_enable(void *a, bool on) { static_cast<Agent *>(a)->tracking = on; return 0; }
EXPORT int bambu_network_track_remove_files(void *) { return 0; }

EXPORT int bambu_network_set_on_local_connect_fn(void *a, BBL::OnLocalConnectedFn fn) {
    static_cast<Agent *>(a)->on_local_connect = fn;
    return 0;
}
EXPORT int bambu_network_connect_printer(void *a, std::string dev_id, std::string dev_ip, std::string username, std::string password, bool) {
    auto *ag = static_cast<Agent *>(a);
    const bool ok = username == "bblp" && !dev_ip.empty() && password != "badcode1";
    ag->connected_dev = ok ? dev_id : std::string();
    auto fn = ag->on_local_connect;
    if (fn) {
        std::thread([fn, dev_id, ok] {
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
            fn(ok ? BBL::ConnectStatusOk : BBL::ConnectStatusFailed, dev_id, ok ? "" : "access code refused");
        }).detach();
    }
    return 0;
}
EXPORT int bambu_network_disconnect_printer(void *a) { static_cast<Agent *>(a)->connected_dev.clear(); return 0; }
EXPORT int bambu_network_start_local_print(void *a, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn) {
    return run_job(static_cast<Agent *>(a), "start_local_print", params, update_fn);
}
EXPORT int bambu_network_start_local_print_with_record(void *a, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn, BBL::OnWaitFn) {
    return run_job(static_cast<Agent *>(a), "start_local_print_with_record", params, update_fn);
}
EXPORT int bambu_network_start_print(void *a, BBL::PrintParams params, BBL::OnUpdateStatusFn update_fn, BBL::WasCancelledFn, BBL::OnWaitFn) {
    auto *ag = static_cast<Agent *>(a);
    if (!ag->login) { log_call("start_print", params); return -6020; }
    return run_job(ag, "start_print", params, update_fn);
}
EXPORT int bambu_network_start_send_gcode_to_sdcard(void *a, BBL::PrintParams params, BBL::OnUpdateStatusFn, BBL::WasCancelledFn, BBL::OnWaitFn) {
    auto *ag = static_cast<Agent *>(a);
    log_call("start_send_gcode_to_sdcard", params);
    return ag->connected_dev == params.dev_id && file_exists(params.filename) ? 0 : -5010;
}
