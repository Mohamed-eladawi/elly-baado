#include "Person.h"
#include <iomanip>
#include <iostream>
#include <stdexcept>

Person::Person(int id, int urgency, const std::string& type, int arrivalMinute, int serviceMinutes)
    : id(id), urgency(urgency), serviceType(type),
      arrivalMinute(arrivalMinute), serviceMinutes(serviceMinutes) {
    if (urgency < 1 || urgency > 5) throw std::invalid_argument("Urgency must be from 1 to 5");
}

void Person::display(int now) const {
    std::cout << "ID: " << id
              << " | Urgency: " << urgency
              << " | Type: " << serviceType
              << " | Wait: " << getWaitingTime(now) << " min"
              << " | Priority: " << std::fixed << std::setprecision(2) << priority
              << (boosted ? " (boosted)" : "") << "\n";
}
