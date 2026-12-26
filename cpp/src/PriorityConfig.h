#ifndef PRIORITYCONFIG_H
#define PRIORITYCONFIG_H

#include <string>
#include <unordered_map>

// Every setting an administrator can change. Setters reject impossible values
// with std::invalid_argument.
class PriorityConfig {
private:
    double urgencyWeight = 0.5;
    double waitingTimeWeight = 0.3;
    double serviceTypeWeight = 0.2;
    std::unordered_map<std::string, double> serviceTypeScores{
        {"emergency", 10.0}, {"vip", 8.0}, {"regular", 5.0}};

    int maxWaitTime = 25;            // minutes before the fairness boost starts
    double boostMultiplier = 0.5;    // boost for each minute over the limit
    int mergeThreshold = 8;          // Regular queue length that counts as "long"

    int simulationDuration = 120;    // minutes during which people arrive
    double arrivalRate = 0.6;        // people per minute
    int numberOfCounters = 3;

public:
    double getUrgencyWeight() const { return urgencyWeight; }
    double getWaitingTimeWeight() const { return waitingTimeWeight; }
    double getServiceTypeWeight() const { return serviceTypeWeight; }
    void setWeights(double urgency, double waiting, double serviceType);

    bool isServiceType(const std::string& type) const { return serviceTypeScores.count(type) > 0; }
    double getServiceTypeScore(const std::string& type) const;
    void setServiceTypeScore(const std::string& type, double score);

    int getMaxWaitTime() const { return maxWaitTime; }
    double getBoostMultiplier() const { return boostMultiplier; }
    void setFairness(int maxWait, double multiplier);

    int getMergeThreshold() const { return mergeThreshold; }
    void setMergeThreshold(int people);

    int getSimulationDuration() const { return simulationDuration; }
    double getArrivalRate() const { return arrivalRate; }
    int getNumberOfCounters() const { return numberOfCounters; }
    void setSimulation(int minutes, double rate, int counters);

    void display() const;
};

#endif
