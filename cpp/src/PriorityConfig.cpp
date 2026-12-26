#include "PriorityConfig.h"
#include <iostream>
#include <stdexcept>

namespace {
void require(bool ok, const char* message) {
    if (!ok) throw std::invalid_argument(message);
}
}

void PriorityConfig::setWeights(double urgency, double waiting, double serviceType) {
    require(urgency >= 0 && waiting >= 0 && serviceType >= 0, "Weights cannot be negative");
    urgencyWeight = urgency;
    waitingTimeWeight = waiting;
    serviceTypeWeight = serviceType;
}

double PriorityConfig::getServiceTypeScore(const std::string& type) const {
    auto found = serviceTypeScores.find(type);
    require(found != serviceTypeScores.end(), "Unknown service type");
    return found->second;
}

void PriorityConfig::setServiceTypeScore(const std::string& type, double score) {
    require(isServiceType(type), "Unknown service type");
    require(score >= 0, "The score cannot be negative");
    serviceTypeScores[type] = score;
}

void PriorityConfig::setFairness(int maxWait, double multiplier) {
    require(maxWait >= 0 && multiplier >= 0, "Fairness settings cannot be negative");
    maxWaitTime = maxWait;
    boostMultiplier = multiplier;
}

void PriorityConfig::setMergeThreshold(int people) {
    require(people >= 1, "The merge threshold must be at least 1");
    mergeThreshold = people;
}

void PriorityConfig::setSimulation(int minutes, double rate, int counters) {
    require(minutes >= 1 && minutes <= 1440, "Duration must be from 1 to 1440 minutes");
    require(rate >= 0 && rate <= 20, "Arrival rate must be from 0 to 20 people per minute");
    require(counters >= 1 && counters <= 50, "Counters must be from 1 to 50");
    simulationDuration = minutes;
    arrivalRate = rate;
    numberOfCounters = counters;
}

void PriorityConfig::display() const {
    std::cout << "\nPriority weights\n"
              << "  Urgency:       " << urgencyWeight << "\n"
              << "  Waiting time:  " << waitingTimeWeight << "\n"
              << "  Service type:  " << serviceTypeWeight << "\n"
              << "Service type scores\n";
    for (const char* type : {"emergency", "vip", "regular"})
        std::cout << "  " << type << ": " << getServiceTypeScore(type) << "\n";
    std::cout << "Fairness\n"
              << "  Longest normal wait: " << maxWaitTime << " min\n"
              << "  Boost per extra min: " << boostMultiplier << "\n"
              << "Merging\n"
              << "  Regular queue is long at: " << mergeThreshold << " people\n"
              << "Simulation\n"
              << "  Duration: " << simulationDuration << " min\n"
              << "  Arrivals: " << arrivalRate << " people/min\n"
              << "  Counters: " << numberOfCounters << "\n";
}
