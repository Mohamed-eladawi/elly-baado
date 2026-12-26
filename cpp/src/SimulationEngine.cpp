#include "SimulationEngine.h"
#include <iostream>

Person SimulationEngine::randomPerson(int id, Random& random) const {
    int roll = random.between(1, 10);
    std::string type = roll == 1 ? "emergency" : roll <= 3 ? "vip" : "regular";
    int urgency = type == "emergency" ? random.between(4, 5) : random.between(1, 4);
    int serviceMinutes = random.between(3, 8);
    return Person(id, urgency, type, clock.now(), serviceMinutes);
}

void SimulationEngine::run(std::uint32_t seed, bool verbose) {
    system.clear();
    reporter.clear();
    clock.reset();

    Random random(seed);
    std::vector<int> freeAt(config.getNumberOfCounters(), 0);   // minute each counter becomes free
    int nextID = 1;

    while (clock.now() < config.getSimulationDuration() || !system.isEmpty()) {
        int now = clock.now();

        if (now < config.getSimulationDuration()) {
            int arrivals = static_cast<int>(config.getArrivalRate());
            if (random.next() < config.getArrivalRate() - arrivals) arrivals++;
            for (int i = 0; i < arrivals; i++) {
                Person person = randomPerson(nextID++, random);
                system.addPerson(person);
                if (verbose) std::cout << "Minute " << now << ": " << person.getID() << " arrives ("
                                       << person.getServiceType() << ", urgency " << person.getUrgency() << ")\n";
            }
        }

        int boosted = system.updatePriorities();
        if (verbose && boosted > 0)
            std::cout << "Minute " << now << ": " << boosted << " waited too long and got a boost\n";

        int moved = system.autoMerge();
        if (verbose && moved > 0)
            std::cout << "Minute " << now << ": " << moved << " moved from Regular to the empty VIP queue\n";

        for (std::size_t c = 0; c < freeAt.size() && !system.isEmpty(); c++) {
            if (freeAt[c] > now) continue;
            Person person = system.serveNext();
            freeAt[c] = now + person.getServiceMinutes();
            int counter = static_cast<int>(c) + 1;
            reporter.addRecord(person, now, counter);
            if (verbose) std::cout << "Minute " << now << ": counter " << counter << " serves " << person.getID()
                                   << " after " << person.getWaitingTime(now) << " min\n";
        }
        clock.advance(1);
    }
}
