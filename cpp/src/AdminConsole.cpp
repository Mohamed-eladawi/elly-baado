#include "AdminConsole.h"
#include <iostream>
#include <sstream>
#include <stdexcept>

namespace {

struct EndOfInput {};

// Reads one value from its own line, and asks again until it is valid.
template <typename T>
T ask(const std::string& question) {
    while (true) {
        std::cout << question << ": ";
        std::string line;
        if (!std::getline(std::cin, line)) throw EndOfInput();
        std::istringstream input(line);
        T value;
        std::string extra;
        if (input >> value && !(input >> extra)) return value;
        std::cout << "Please enter one valid value.\n";
    }
}

int menu(const std::string& title, std::initializer_list<const char*> options) {
    std::cout << "\n" << title << "\n";
    int number = 1;
    for (const char* option : options) std::cout << "  " << number++ << ". " << option << "\n";
    return ask<int>("Choice");
}

}

void AdminConsole::settingsMenu() {
    config.display();
    switch (menu("Change", {"Priority weights", "Service type score", "Fairness", "Merge threshold", "Simulation", "Back"})) {
    case 1: {
        double urgency = ask<double>("Urgency weight");
        double waiting = ask<double>("Waiting time weight");
        config.setWeights(urgency, waiting, ask<double>("Service type weight"));
        break;
    }
    case 2: {
        std::string type = ask<std::string>("Type (emergency, vip, regular)");
        config.setServiceTypeScore(type, ask<double>("Score"));
        break;
    }
    case 3: {
        int limit = ask<int>("Longest normal wait in minutes");
        config.setFairness(limit, ask<double>("Boost for each extra minute"));
        break;
    }
    case 4: config.setMergeThreshold(ask<int>("People")); break;
    case 5: {
        int minutes = ask<int>("Duration in minutes");
        double rate = ask<double>("People per minute");
        config.setSimulation(minutes, rate, ask<int>("Counters"));
        break;
    }
    default: return;
    }
    system.updatePriorities();
    std::cout << "Saved.\n";
}

void AdminConsole::addPerson() {
    int id = ask<int>("ID");
    int urgency = ask<int>("Urgency (1 to 5)");
    std::string type = ask<std::string>("Type (emergency, vip, regular)");
    system.addPerson(Person(id, urgency, type, clock.now()));
    system.getQueueForType(type).display(clock.now());
}

void AdminConsole::queueMenu() {
    switch (menu("Queues", {"Add a person", "Serve next", "View queues", "Let time pass", "Merge two queues", "Back"})) {
    case 1: addPerson(); break;
    case 2: {
        Person person = system.serveNext();
        reporter.addRecord(person, clock.now());
        std::cout << "Serving ";
        person.display(clock.now());
        break;
    }
    case 3: system.display(); break;
    case 4: {
        clock.advance(ask<int>("Minutes"));
        std::cout << system.updatePriorities() << " people passed the waiting limit.\n";
        system.display();
        break;
    }
    case 5: {
        std::string from = ask<std::string>("From (Emergency, VIP, Regular)");
        std::cout << system.mergeQueues(from, ask<std::string>("To")) << " people moved.\n";
        break;
    }
    }
}

void AdminConsole::runSimulation() {
    unsigned seed = ask<unsigned>("Seed (any whole number, the same one repeats the same day)");
    simulator.run(seed, true);
    reporter.printSummary();
}

void AdminConsole::reportMenu() {
    int choice = menu("Reports", {"Summary", "All records", "One service type", "Longest wait first",
                                  "Highest priority first", "Longest service first", "Last minutes only", "Clear", "Back"});
    switch (choice) {
    case 1: reporter.printSummary(); break;
    case 2: reporter.print("all", SortBy::ServedOrder); break;
    case 3: reporter.print(ask<std::string>("Type (emergency, vip, regular)"), SortBy::ServedOrder); break;
    case 4: reporter.print("all", SortBy::WaitTime); break;
    case 5: reporter.print("all", SortBy::Priority); break;
    case 6: reporter.print("all", SortBy::ServiceTime); break;
    case 7: reporter.print("all", SortBy::ServedOrder, clock.now() - ask<int>("Minutes")); break;
    case 8: reporter.clear(); break;
    }
}

void AdminConsole::run() {
    std::cout << "Elly Baado Queue Management System\n";
    while (true) {
        try {
            switch (menu("Main menu", {"Queues", "Run a simulation", "Reports", "Settings", "Exit"})) {
            case 1: queueMenu(); break;
            case 2: runSimulation(); break;
            case 3: reportMenu(); break;
            case 4: settingsMenu(); break;
            case 5: return;
            }
        }
        catch (const EndOfInput&) { return; }
        catch (const std::exception& error) { std::cout << error.what() << "\n"; }
    }
}
