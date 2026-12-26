#ifndef SIMCLOCK_H
#define SIMCLOCK_H

// The system's own clock, in minutes. Waiting times are measured with it, so a
// simulated hour really is an hour for the people in the queues.
class SimClock {
private:
    int minutes = 0;

public:
    int now() const { return minutes; }
    void advance(int by) { if (by > 0) minutes += by; }
    void reset() { minutes = 0; }
};

#endif
