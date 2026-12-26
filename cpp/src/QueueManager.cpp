#include "QueueManager.h"
#include <iostream>

double QueueManager::calculatePriority(const Person& person, int now) const {
    return person.getUrgency() * config.getUrgencyWeight()
         + person.getWaitingTime(now) * config.getWaitingTimeWeight()
         + config.getServiceTypeScore(person.getServiceType()) * config.getServiceTypeWeight()
         + fairness.boostFor(person, now);
}

void QueueManager::score(Person& person, int now) const {
    person.setPriority(calculatePriority(person, now));
    person.setBoosted(fairness.needsBoost(person, now));
}

void QueueManager::enqueue(Person person, int now) {
    score(person, now);
    heap.push(person);
}

int QueueManager::updatePriorities(int now) {
    int newlyBoosted = 0;
    heap.updateAll([&](Person& person) {
        bool before = person.isBoosted();
        score(person, now);
        if (person.isBoosted() && !before) newlyBoosted++;
    });
    return newlyBoosted;
}

void QueueManager::display(int now) const {
    std::cout << "\n" << name << " queue (" << size() << ")\n";
    int place = 1;
    for (const Person& person : inServingOrder()) {
        std::cout << "  " << place++ << ". ";
        person.display(now);
    }
}
