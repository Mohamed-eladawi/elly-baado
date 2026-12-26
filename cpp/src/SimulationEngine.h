#ifndef SIMULATIONENGINE_H
#define SIMULATIONENGINE_H

#include "MultiQueueSystem.h"
#include "PriorityConfig.h"
#include "Random.h"
#include "ReportGenerator.h"
#include "SimClock.h"
#include <cstdint>
#include <vector>

// Runs a random day: people arrive for the configured duration, then the
// counters keep working until everyone has been served.
class SimulationEngine {
private:
    MultiQueueSystem& system;
    PriorityConfig& config;
    SimClock& clock;
    ReportGenerator& reporter;

    Person randomPerson(int id, Random& random) const;

public:
    SimulationEngine(MultiQueueSystem& sys, PriorityConfig& cfg, SimClock& clk, ReportGenerator& rep)
        : system(sys), config(cfg), clock(clk), reporter(rep) {}

    // Clears the queues, the clock and the report history, then runs.
    // The same seed and settings always give the same result.
    void run(std::uint32_t seed, bool verbose);
};

#endif
