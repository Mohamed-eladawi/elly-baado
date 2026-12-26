#ifndef FAIRNESSMONITOR_H
#define FAIRNESSMONITOR_H

#include "Person.h"
#include "PriorityConfig.h"

// Decides who has waited too long and how much extra priority they get.
class FairnessMonitor {
private:
    const PriorityConfig& config;

public:
    explicit FairnessMonitor(const PriorityConfig& cfg) : config(cfg) {}

    bool needsBoost(const Person& person, int now) const {
        return person.getWaitingTime(now) > config.getMaxWaitTime();
    }

    // Depends only on the waiting time, so checking twice in the same minute
    // cannot add the boost twice.
    double boostFor(const Person& person, int now) const {
        if (!needsBoost(person, now)) return 0.0;
        return (person.getWaitingTime(now) - config.getMaxWaitTime()) * config.getBoostMultiplier();
    }
};

#endif
