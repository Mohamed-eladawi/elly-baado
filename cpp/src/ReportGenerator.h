#ifndef REPORTGENERATOR_H
#define REPORTGENERATOR_H

#include "Person.h"
#include <string>
#include <vector>

struct ServiceRecord {
    int personID;
    std::string serviceType;
    int urgency;
    int servedAt;         // minute
    int counter;          // 0 when served by hand from the console
    int waitingTime;      // minutes
    int serviceTime;      // minutes
    double priority;
};

struct WaitStats {
    int count = 0;
    double average = 0.0;
    int longest = 0;
};

enum class SortBy { ServedOrder, WaitTime, ServiceTime, Priority };

// Remembers everyone who was served, and builds filtered and sorted reports.
class ReportGenerator {
private:
    std::vector<ServiceRecord> history;

public:
    void addRecord(const Person& person, int servedAt, int counter = 0);
    void clear() { history.clear(); }
    const std::vector<ServiceRecord>& records() const { return history; }

    // type "all" keeps every service type. fromMinute drops older records.
    std::vector<ServiceRecord> select(const std::string& type, SortBy order, int fromMinute = 0) const;

    WaitStats stats(const std::string& type) const;

    void print(const std::string& type, SortBy order, int fromMinute = 0) const;
    void printSummary() const;
};

#endif
