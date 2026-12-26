#include "ReportGenerator.h"
#include <algorithm>
#include <iomanip>
#include <iostream>

void ReportGenerator::addRecord(const Person& person, int servedAt, int counter) {
    history.push_back({person.getID(), person.getServiceType(), person.getUrgency(), servedAt, counter,
                       person.getWaitingTime(servedAt), person.getServiceMinutes(), person.getPriority()});
}

std::vector<ServiceRecord> ReportGenerator::select(const std::string& type, SortBy order, int fromMinute) const {
    std::vector<ServiceRecord> result;
    for (const ServiceRecord& record : history)
        if ((type == "all" || record.serviceType == type) && record.servedAt >= fromMinute)
            result.push_back(record);

    // Largest first. A stable sort keeps the serving order between equal records.
    auto sortDescending = [&](auto field) {
        std::stable_sort(result.begin(), result.end(),
            [&](const ServiceRecord& a, const ServiceRecord& b) { return a.*field > b.*field; });
    };
    if (order == SortBy::WaitTime) sortDescending(&ServiceRecord::waitingTime);
    if (order == SortBy::ServiceTime) sortDescending(&ServiceRecord::serviceTime);
    if (order == SortBy::Priority) sortDescending(&ServiceRecord::priority);
    return result;
}

WaitStats ReportGenerator::stats(const std::string& type) const {
    WaitStats result;
    double total = 0;
    for (const ServiceRecord& record : history) {
        if (type != "all" && record.serviceType != type) continue;
        result.count++;
        total += record.waitingTime;
        result.longest = std::max(result.longest, record.waitingTime);
    }
    if (result.count > 0) result.average = total / result.count;
    return result;
}

void ReportGenerator::print(const std::string& type, SortBy order, int fromMinute) const {
    std::vector<ServiceRecord> rows = select(type, order, fromMinute);
    std::cout << "\nService report (" << rows.size() << " records)\n";
    if (rows.empty()) return;
    std::cout << std::left << std::setw(8) << "ID" << std::setw(12) << "Type" << std::setw(9) << "Urgency"
              << std::setw(11) << "Served at" << std::setw(9) << "Wait" << std::setw(9) << "Service"
              << "Priority\n";
    for (const ServiceRecord& row : rows)
        std::cout << std::setw(8) << row.personID << std::setw(12) << row.serviceType << std::setw(9) << row.urgency
                  << std::setw(11) << row.servedAt << std::setw(9) << row.waitingTime << std::setw(9)
                  << row.serviceTime << std::fixed << std::setprecision(2) << row.priority << "\n";
    std::cout << std::right;
}

void ReportGenerator::printSummary() const {
    std::cout << "\n" << std::left << std::setw(12) << "Type" << std::setw(9) << "Served"
              << std::setw(16) << "Average wait" << "Longest wait\n";
    for (const char* type : {"emergency", "vip", "regular", "all"}) {
        WaitStats s = stats(type);
        std::cout << std::setw(12) << type << std::setw(9) << s.count << std::setw(16) << std::fixed
                  << std::setprecision(1) << s.average << s.longest << "\n";
    }
    std::cout << std::right;
}
