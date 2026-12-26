#include "AdminConsole.h"
#include <iomanip>
#include <iostream>
#include <string>

// smart_queue               opens the menus
// smart_queue --csv SEED    prints one simulated day as CSV
int main(int argc, char** argv) {
    PriorityConfig config;
    SimClock clock;
    MultiQueueSystem system(config, clock);
    ReportGenerator reporter;
    SimulationEngine simulator(system, config, clock, reporter);

    if (argc == 3 && std::string(argv[1]) == "--csv") {
        simulator.run(static_cast<std::uint32_t>(std::stoul(argv[2])), false);
        std::cout << "id,type,urgency,served_at,counter,wait,service,priority\n" << std::fixed << std::setprecision(6);
        for (const ServiceRecord& r : reporter.records())
            std::cout << r.personID << ',' << r.serviceType << ',' << r.urgency << ',' << r.servedAt << ','
                      << r.counter << ',' << r.waitingTime << ',' << r.serviceTime << ',' << r.priority << "\n";
        return 0;
    }

    AdminConsole(config, clock, system, simulator, reporter).run();
    return 0;
}
