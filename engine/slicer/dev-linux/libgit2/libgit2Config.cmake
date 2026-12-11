# Developer build on Linux only: lets the source fork find the system libgit2
# through pkg-config. Release builds use the libgit2 the fork builds itself.
find_package(PkgConfig REQUIRED)
pkg_check_modules(SYS_LIBGIT2 REQUIRED IMPORTED_TARGET libgit2)
if (NOT TARGET libgit2::libgit2package)
    add_library(libgit2::libgit2package INTERFACE IMPORTED)
    target_link_libraries(libgit2::libgit2package INTERFACE PkgConfig::SYS_LIBGIT2)
endif ()
set(libgit2_FOUND TRUE)
