#ifndef MULTIQUEUESYSTEM_H
#define MULTIQUEUESYSTEM_H

#include "FairnessMonitor.h"
#include "PriorityConfig.h"
#include "QueueManager.h"
#include "SimClock.h"
#include <array>
#include <string>

// The three queues, and the choice of who is served next.
class MultiQueueSystem {
private:
    PriorityConfig& config;
    SimClock& clock;
    FairnessMonitor fairness;
    std::array<QueueManager, 3> queues;   // Emergency, VIP, Regular

public:
    MultiQueueSystem(PriorityConfig& cfg, SimClock& clk);

    // The queues refer to members of this object, so it must not be copied.
    MultiQueueSystem(const MultiQueueSystem&) = delete;
    MultiQueueSystem& operator=(const MultiQueueSystem&) = delete;

    QueueManager& getQueue(const std::string& name);
    QueueManager& getQueueForType(const std::string& serviceType);

    void addPerson(const Person& person);

    // Serves the highest priority among the three queues.
    Person serveNext();

    bool isEmpty() const { return totalSize() == 0; }
    int totalSize() const;
    int updatePriorities();
    void clear();

    // Moves everyone from one queue to another. Returns how many moved.
    int mergeQueues(const std::string& source, const std::string& destination);

    // When the VIP queue is empty and the Regular queue is long, sends the
    // Regular queue to the VIP one. Returns how many moved.
    int autoMerge();

    void display() const;
};

#endif
