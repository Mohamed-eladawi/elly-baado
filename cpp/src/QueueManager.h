#ifndef QUEUEMANAGER_H
#define QUEUEMANAGER_H

#include "FairnessMonitor.h"
#include "MaxHeap.h"
#include "Person.h"
#include "PriorityConfig.h"
#include <string>
#include <vector>

// One priority queue (VIP, Regular or Emergency).
class QueueManager {
private:
    std::string name;
    const PriorityConfig& config;
    const FairnessMonitor& fairness;
    MaxHeap<Person, ServedBefore> heap;

    void score(Person& person, int now) const;

public:
    QueueManager(const std::string& name, const PriorityConfig& cfg, const FairnessMonitor& monitor)
        : name(name), config(cfg), fairness(monitor) {}

    const std::string& getName() const { return name; }
    bool isEmpty() const { return heap.isEmpty(); }
    int size() const { return static_cast<int>(heap.size()); }
    const Person& front() const { return heap.top(); }
    std::vector<Person> inServingOrder() const { return heap.sorted(); }

    double calculatePriority(const Person& person, int now) const;

    void enqueue(Person person, int now);
    Person dequeue() { return heap.pop(); }
    void clear() { heap.clear(); }

    // Recalculates every score. Returns how many people passed the fairness
    // limit since the last call.
    int updatePriorities(int now);

    void display(int now) const;
};

#endif
