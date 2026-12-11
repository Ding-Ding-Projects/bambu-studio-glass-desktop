# Included by the source fork's top-level project() call:
#   cmake -S <fork> -B <build> -DCMAKE_PROJECT_BambuStudio_INCLUDE=<this file> -DSLIC3R_GUI=OFF ...
# It adds the bsg-slicer driver to the fork's own build once all of the fork's
# targets exist, so the driver links the fork's slicing library with exactly the
# options and libraries the fork builds it with. The fork's files are not changed.

get_property(_bsg_slicer_injected GLOBAL PROPERTY BSG_SLICER_INJECTED)
if (NOT _bsg_slicer_injected)
    set_property(GLOBAL PROPERTY BSG_SLICER_INJECTED TRUE)

    set(BSG_SLICER_DIR "${CMAKE_CURRENT_LIST_DIR}" CACHE PATH "Folder holding the bsg-slicer driver")

    # The fork links one combined OpenCV library called opencv_world, which is
    # what its own dependency build produces. A system OpenCV split into modules
    # (Ubuntu, Debian) has no such library. BSG_SLICER_OPENCV_MODULES=ON stands
    # in for it with the three modules the slicing library uses.
    option(BSG_SLICER_OPENCV_MODULES "Use opencv_core, opencv_imgproc and opencv_imgcodecs in place of opencv_world" OFF)
    if (BSG_SLICER_OPENCV_MODULES AND NOT TARGET opencv_world)
        find_package(OpenCV REQUIRED core imgproc imgcodecs)
        add_library(opencv_world INTERFACE)
        target_include_directories(opencv_world SYSTEM INTERFACE ${OpenCV_INCLUDE_DIRS})
        target_link_libraries(opencv_world INTERFACE opencv_core opencv_imgproc opencv_imgcodecs)
    endif ()

    cmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL include "${BSG_SLICER_DIR}/driver.cmake")
endif ()
