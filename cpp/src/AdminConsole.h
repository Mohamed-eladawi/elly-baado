#ifndef ADMINCONSOLE_H
#define ADMINCONSOLE_H

#include "MultiQueueSystem.h"
#include "PriorityConfig.h"
#include "ReportGenerator.h"
#include "SimClock.h"
#include "SimulationEngine.h"

// The text menus.
class AdminConsole {
private:
    PriorityConfig& config;
    SimClock& clock;
    MultiQueueSystem& system;
    SimulationEngine& simulator;
    ReportGenerator& reporter;

    void settingsMenu();
    void queueMenu();
    void reportMenu();
    void addPerson();
    void runSimulation();

public:
    AdminConsole(PriorityConfig& cfg, SimClock& clk, MultiQueueSystem& sys, SimulationEngine& sim, ReportGenerator& rep)
        : config(cfg), clock(clk), system(sys), simulator(sim), reporter(rep) {}

    void run();
};

#endif
