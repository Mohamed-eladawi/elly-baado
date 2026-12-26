#ifndef RANDOM_H
#define RANDOM_H

#include <cstdint>

// Small seeded generator (mulberry32). The website uses the same one, so the
// same seed gives the same people in both versions.
class Random {
private:
    std::uint32_t state;

public:
    explicit Random(std::uint32_t seed) : state(seed) {}

    // A number in [0, 1).
    double next() {
        state += 0x6D2B79F5u;
        std::uint32_t t = (state ^ (state >> 15)) * (1u | state);
        t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t;
        return (t ^ (t >> 14)) / 4294967296.0;
    }

    // A whole number from min to max, both included.
    int between(int min, int max) {
        return min + static_cast<int>(next() * (max - min + 1));
    }
};

#endif
