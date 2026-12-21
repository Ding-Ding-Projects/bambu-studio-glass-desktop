cmake_minimum_required(VERSION 3.16)
project(bsg_engine VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(MSVC)
  add_compile_options(/W4 /permissive- /utf-8)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
else()
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

add_library(bsg_core STATIC
  src/mesh.cpp
  src/slicer.cpp
  src/gcode.cpp
)
target_include_directories(bsg_core PUBLIC src)

add_executable(bsg-engine src/main.cpp)
target_link_libraries(bsg-engine PRIVATE bsg_core)
if(NOT MSVC AND NOT APPLE)
  target_link_options(bsg-engine PRIVATE -static-libstdc++ -static-libgcc)
endif()

# Host for Bambu's network plugin. It shares std::string with the plugin, so it uses the
# DLL C++ runtime on Windows, unlike the engine.
add_executable(bsg-cloud cloud/cloud_host.cpp)
target_include_directories(bsg-cloud PRIVATE src)
if(MSVC)
  set_property(TARGET bsg-cloud PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>DLL")
elseif(NOT APPLE)
  target_link_libraries(bsg-cloud PRIVATE ${CMAKE_DL_LIBS})
endif()

include(CTest)
if(BUILD_TESTING)
  add_executable(bsg-engine-tests tests/test_main.cpp)
  target_link_libraries(bsg-engine-tests PRIVATE bsg_core)
  add_test(NAME engine-unit-tests COMMAND bsg-engine-tests)
  add_test(NAME engine-cli-version COMMAND bsg-engine version)
  add_library(bambu_networking_fake SHARED cloud/fake_plugin.cpp)
  target_include_directories(bambu_networking_fake PRIVATE src)
  if(MSVC)
    set_property(TARGET bambu_networking_fake PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>DLL")
  endif()
endif()

install(TARGETS bsg-engine bsg-cloud RUNTIME DESTINATION bin)
