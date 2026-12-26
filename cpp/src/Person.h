#ifndef PERSON_H
#define PERSON_H

#include <string>

class Person {
private:
    int id = 0;
    int urgency = 1;               // 1 to 5, 5 is the most urgent
    std::string serviceType = "regular";
    int arrivalMinute = 0;
    int serviceMinutes = 0;        // how long the counter needs
    double priority = 0.0;
    bool boosted = false;          // has passed the fairness limit

public:
    Person() = default;
    Person(int id, int urgency, const std::string& type, int arrivalMinute, int serviceMinutes = 5);

    int getID() const { return id; }
    int getUrgency() const { return urgency; }
    const std::string& getServiceType() const { return serviceType; }
    int getArrivalMinute() const { return arrivalMinute; }
    int getServiceMinutes() const { return serviceMinutes; }
    double getPriority() const { return priority; }
    bool isBoosted() const { return boosted; }

    int getWaitingTime(int now) const { return now - arrivalMinute; }

    void setPriority(double value) { priority = value; }
    void setBoosted(bool value) { boosted = value; }

    void display(int now) const;
};

// Serving order: higher priority first, then who arrived first, then the lower ID.
struct ServedBefore {
    bool operator()(const Person& a, const Person& b) const {
        if (a.getPriority() != b.getPriority()) return a.getPriority() > b.getPriority();
        if (a.getArrivalMinute() != b.getArrivalMinute()) return a.getArrivalMinute() < b.getArrivalMinute();
        return a.getID() < b.getID();
    }
};

#endif
