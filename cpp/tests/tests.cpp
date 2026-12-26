#include "../src/MultiQueueSystem.h"
#include "../src/ReportGenerator.h"
#include "../src/SimulationEngine.h"
#include <cmath>
#include <iostream>
#include <set>

static int failures = 0;

static void check(bool ok, const std::string& name) {
    std::cout << (ok ? "ok    " : "FAIL  ") << name << "\n";
    if (!ok) failures++;
}
static bool near(double a, double b) { return std::fabs(a - b) < 1e-9; }

struct World {
    PriorityConfig config;
    SimClock clock;
    MultiQueueSystem system{config, clock};
    ReportGenerator reporter;
    SimulationEngine simulator{system, config, clock, reporter};
    void add(int id, int urgency, const std::string& type) {
        system.addPerson(Person(id, urgency, type, clock.now()));
    }
};

int main() {
    {
        MaxHeap<int, std::greater<int>> heap;
        Random random(7);
        std::multiset<int, std::greater<int>> expected;
        bool same = true;
        for (int i = 0; i < 20000; i++) {
            if (expected.empty() || random.next() < 0.6) {
                int value = random.between(0, 500);
                heap.push(value);
                expected.insert(value);
            } else {
                same = same && heap.pop() == *expected.begin();
                expected.erase(expected.begin());
            }
        }
        check(same && heap.size() == expected.size(), "heap always gives the largest item");
    }
    {
        World w;
        w.add(101, 5, "emergency");
        check(near(w.system.getQueue("Emergency").front().getPriority(), 4.5), "score matches the project brief (4.5)");
    }
    {
        World w;
        w.add(401, 2, "regular");
        w.clock.advance(30);
        check(w.system.updatePriorities() == 1, "30 minutes passes the 25 minute limit");
        check(near(w.system.getQueue("Regular").front().getPriority(), 13.5), "boosted score matches the brief (13.5)");
        check(w.system.updatePriorities() == 0 &&
              near(w.system.getQueue("Regular").front().getPriority(), 13.5), "checking again does not boost twice");
    }
    {
        World w;
        w.add(1, 1, "regular");
        w.clock.advance(20);
        w.add(2, 5, "emergency");
        w.system.updatePriorities();
        check(w.system.serveNext().getID() == 1, "someone who waited long enough goes before a new emergency");
        check(w.system.serveNext().getID() == 2, "then the emergency is served");
    }
    {
        World w;
        w.add(5, 3, "regular");
        w.add(4, 3, "regular");
        check(w.system.serveNext().getID() == 4, "equal people are served by ID");
    }
    {
        World w;
        for (int i = 0; i < 5000; i++) w.add(i, 1 + i % 5, "regular");
        check(w.system.totalSize() == 5000, "nobody is dropped from a long queue");
        check(w.system.autoMerge() == 5000 && w.system.getQueue("VIP").size() == 5000, "merging moves everyone");
    }
    {
        World w;
        for (int i = 0; i < 7; i++) w.add(i, 1, "regular");
        check(w.system.autoMerge() == 0, "a short Regular queue is not merged");
    }
    {
        World w;
        bool allServed = true, waited = false, counters = true;
        for (std::uint32_t seed = 1; seed <= 200; seed++) {
            w.simulator.run(seed, false);
            std::set<int> ids;
            std::vector<int> freeAt(w.config.getNumberOfCounters() + 1, 0);
            for (const ServiceRecord& r : w.reporter.records()) {
                ids.insert(r.personID);
                if (r.waitingTime > 0) waited = true;
                if (r.servedAt < freeAt[r.counter]) counters = false;
                freeAt[r.counter] = r.servedAt + r.serviceTime;
            }
            allServed = allServed && w.system.isEmpty() && ids.size() == w.reporter.records().size()
                        && (ids.empty() || *ids.rbegin() == static_cast<int>(ids.size()));
        }
        check(allServed, "200 simulated days: everyone is served exactly once");
        check(waited, "waiting times are real, not always zero");
        check(counters, "a counter never serves two people at once");
        check(!w.reporter.records().empty(), "the simulation fills the report");
    }
    {
        World w;
        w.simulator.run(3, false);
        auto rows = w.reporter.select("regular", SortBy::WaitTime);
        bool sorted = !rows.empty();
        for (std::size_t i = 1; i < rows.size(); i++) sorted = sorted && rows[i - 1].waitingTime >= rows[i].waitingTime;
        for (const ServiceRecord& r : rows) sorted = sorted && r.serviceType == "regular";
        check(sorted, "reports filter and sort");
    }
    {
        World w;
        int rejected = 0;
        try { w.config.setWeights(-1, 0, 0); } catch (const std::invalid_argument&) { rejected++; }
        try { w.config.setSimulation(60, 0.5, 0); } catch (const std::invalid_argument&) { rejected++; }
        try { w.add(1, 9, "regular"); } catch (const std::invalid_argument&) { rejected++; }
        try { w.add(1, 3, "unknown"); } catch (const std::invalid_argument&) { rejected++; }
        check(rejected == 4 && w.system.isEmpty(), "impossible values are rejected");
    }
    std::cout << (failures ? "Some tests failed\n" : "All tests passed\n");
    return failures ? 1 : 0;
}
