cmake_minimum_required(VERSION 3.16)
project(SmartQueue CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(smart_queue_core
    src/Person.cpp src/PriorityConfig.cpp src/QueueManager.cpp
    src/MultiQueueSystem.cpp src/ReportGenerator.cpp src/SimulationEngine.cpp)

add_executable(smart_queue src/main.cpp src/AdminConsole.cpp)
target_link_libraries(smart_queue smart_queue_core)

enable_testing()
add_executable(smart_queue_tests tests/tests.cpp)
target_link_libraries(smart_queue_tests smart_queue_core)
add_test(NAME smart_queue_tests COMMAND smart_queue_tests)
