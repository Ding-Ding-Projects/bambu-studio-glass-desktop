// A stand-in for Bambu's network plugin with the same exported functions, for tests only.
// SPDX-License-Identifier: AGPL-3.0-or-later
#include <string>

#if defined(_WIN32)
#define EXPORT extern "C" __declspec(dllexport)
#else
#define EXPORT extern "C" __attribute__((visibility("default")))
#endif

namespace {
struct Agent { bool login = false; bool tracking = true; std::string name; std::string country; };
}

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
