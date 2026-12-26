#include "MultiQueueSystem.h"
#include <iostream>
#include <stdexcept>

MultiQueueSystem::MultiQueueSystem(PriorityConfig& cfg, SimClock& clk)
    : config(cfg), clock(clk), fairness(cfg),
      queues{QueueManager("Emergency", cfg, fairness),
             QueueManager("VIP", cfg, fairness),
             QueueManager("Regular", cfg, fairness)} {}

QueueManager& MultiQueueSystem::getQueue(const std::string& name) {
    for (QueueManager& queue : queues)
        if (queue.getName() == name) return queue;
    throw std::invalid_argument("There is no queue called '" + name + "'");
}

QueueManager& MultiQueueSystem::getQueueForType(const std::string& serviceType) {
    if (serviceType == "emergency") return getQueue("Emergency");
    if (serviceType == "vip") return getQueue("VIP");
    if (serviceType == "regular") return getQueue("Regular");
    throw std::invalid_argument("Unknown service type '" + serviceType + "'");
}

void MultiQueueSystem::addPerson(const Person& person) {
    getQueueForType(person.getServiceType()).enqueue(person, clock.now());
}

Person MultiQueueSystem::serveNext() {
    QueueManager* best = nullptr;
    ServedBefore servedBefore;
    for (QueueManager& queue : queues) {
        if (queue.isEmpty()) continue;
        if (!best || servedBefore(queue.front(), best->front())) best = &queue;
    }
    if (!best) throw std::runtime_error("All queues are empty");
    return best->dequeue();
}

int MultiQueueSystem::totalSize() const {
    int total = 0;
    for (const QueueManager& queue : queues) total += queue.size();
    return total;
}

int MultiQueueSystem::updatePriorities() {
    int boosted = 0;
    for (QueueManager& queue : queues) boosted += queue.updatePriorities(clock.now());
    return boosted;
}

void MultiQueueSystem::clear() {
    for (QueueManager& queue : queues) queue.clear();
}

int MultiQueueSystem::mergeQueues(const std::string& source, const std::string& destination) {
    QueueManager& from = getQueue(source);
    QueueManager& to = getQueue(destination);
    if (&from == &to) throw std::invalid_argument("Choose two different queues");
    int moved = 0;
    for (; !from.isEmpty(); moved++) to.enqueue(from.dequeue(), clock.now());
    return moved;
}

int MultiQueueSystem::autoMerge() {
    if (!getQueue("VIP").isEmpty()) return 0;
    if (getQueue("Regular").size() < config.getMergeThreshold()) return 0;
    return mergeQueues("Regular", "VIP");
}

void MultiQueueSystem::display() const {
    std::cout << "\nMinute " << clock.now() << ", " << totalSize() << " waiting\n";
    for (const QueueManager& queue : queues) queue.display(clock.now());
}
