# bsg-slicer: a small command-line driver over the source fork's slicing library.
# inject.cmake includes this file at the end of the fork's top-level CMakeLists.txt
# (see README.md), where the libslic3r target already exists.

if (NOT TARGET libslic3r)
    message(FATAL_ERROR "bsg-slicer builds inside the source fork's build. See engine/slicer/README.md.")
endif ()

set(BSG_FORK_COMMIT "unknown" CACHE STRING "Commit of the source fork this driver is built in")

# A system cereal package may only define cereal::cereal. The fork links the
# plain name, so give it one (cereal is headers only).
if (NOT TARGET cereal)
    add_library(cereal INTERFACE)
    if (TARGET cereal::cereal)
        target_link_libraries(cereal INTERFACE cereal::cereal)
    endif ()
endif ()

add_executable(bsg-slicer "${BSG_SLICER_DIR}/src/main.cpp")
target_compile_features(bsg-slicer PRIVATE cxx_std_17)
target_compile_definitions(bsg-slicer PRIVATE BSG_FORK_COMMIT="${BSG_FORK_COMMIT}")
target_include_directories(bsg-slicer PRIVATE "${CMAKE_SOURCE_DIR}/src")
target_link_libraries(bsg-slicer PRIVATE libslic3r cereal)
if (UNIX AND NOT APPLE)
    target_link_libraries(bsg-slicer PRIVATE ${CMAKE_DL_LIBS} Threads::Threads)
endif ()
if (MSVC)
    target_compile_options(bsg-slicer PRIVATE /utf-8 /bigobj)
endif ()
set_target_properties(bsg-slicer PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bsg-slicer")
