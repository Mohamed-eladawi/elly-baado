#ifndef MAXHEAP_H
#define MAXHEAP_H

#include <algorithm>
#include <cstddef>
#include <stdexcept>
#include <utility>
#include <vector>

// Binary max-heap stored in an array that grows as needed.
// Better(a, b) returns true when a must leave the heap before b.
//
//   push, pop : O(log n)      top : O(1)      rebuild : O(n)
template <typename T, typename Better>
class MaxHeap {
private:
    std::vector<T> items;
    Better better;

    void siftUp(std::size_t i) {
        while (i > 0) {
            std::size_t parent = (i - 1) / 2;
            if (!better(items[i], items[parent])) return;
            std::swap(items[i], items[parent]);
            i = parent;
        }
    }

    void siftDown(std::size_t i) {
        while (true) {
            std::size_t best = i;
            std::size_t left = 2 * i + 1;
            std::size_t right = left + 1;
            if (left < items.size() && better(items[left], items[best])) best = left;
            if (right < items.size() && better(items[right], items[best])) best = right;
            if (best == i) return;
            std::swap(items[i], items[best]);
            i = best;
        }
    }

public:
    bool isEmpty() const { return items.empty(); }
    std::size_t size() const { return items.size(); }
    void clear() { items.clear(); }

    const T& top() const {
        if (items.empty()) throw std::runtime_error("The heap is empty");
        return items.front();
    }

    void push(const T& item) {
        items.push_back(item);
        siftUp(items.size() - 1);
    }

    T pop() {
        T result = top();
        items.front() = items.back();
        items.pop_back();
        if (!items.empty()) siftDown(0);
        return result;
    }

    // Applies change(item) to every item, then restores the heap order.
    template <typename Change>
    void updateAll(Change change) {
        for (T& item : items) change(item);
        for (std::size_t i = items.size() / 2; i-- > 0;) siftDown(i);
    }

    // The array behind the heap, in heap order.
    const std::vector<T>& data() const { return items; }

    // A copy in serving order.
    std::vector<T> sorted() const {
        std::vector<T> copy = items;
        std::sort(copy.begin(), copy.end(), better);
        return copy;
    }
};

#endif
