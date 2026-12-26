// Binary max-heap in a plain array. Same design as cpp/src/MaxHeap.h.
// servedBefore(a, b) returns true when a must leave the heap before b.
window.SQ = window.SQ || {};

SQ.MaxHeap = class {
  constructor(servedBefore) {
    this.items = [];
    this.servedBefore = servedBefore;
  }

  get size() { return this.items.length; }
  top() { return this.items[0]; }
  clear() { this.items = []; }

  push(item) {
    this.items.push(item);
    this.siftUp(this.items.length - 1);
  }

  pop() {
    const first = this.items[0];
    this.remove(first);
    return first;
  }

  // Takes out any item. O(1) to find the top, O(n) to find another one.
  remove(item) {
    const index = this.items.indexOf(item);
    if (index < 0) return false;
    const last = this.items.pop();
    if (index < this.items.length) {
      this.items[index] = last;
      this.siftUp(index);
      this.siftDown(index);
    }
    return true;
  }

  // Applies change(item) to every item, then restores the heap order in O(n).
  updateAll(change) {
    this.items.forEach(change);
    for (let i = (this.items.length >> 1) - 1; i >= 0; i--) this.siftDown(i);
  }

  sorted() {
    return [...this.items].sort((a, b) => (this.servedBefore(a, b) ? -1 : 1));
  }

  siftUp(i) {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.servedBefore(this.items[i], this.items[parent])) return;
      this.swap(i, parent);
      i = parent;
    }
  }

  siftDown(i) {
    for (;;) {
      let best = i;
      for (const child of [2 * i + 1, 2 * i + 2]) {
        if (child < this.items.length && this.servedBefore(this.items[child], this.items[best])) best = child;
      }
      if (best === i) return;
      this.swap(i, best);
      i = best;
    }
  }

  swap(i, j) { [this.items[i], this.items[j]] = [this.items[j], this.items[i]]; }
};
