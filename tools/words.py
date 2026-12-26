"""The words that make up every spoken number, up to 999.

n = a number on its own, a = the same number after "and", h = hundreds,
p = "number", c = "counter". 125 in Arabic is h1 + n5 + a20.
"""
AR = ("واحد اتنين تلاتة أربعة خمسة ستة سبعة تمانية تسعة عشرة حداشر اتناشر تلتاشر أربعتاشر خمستاشر ستاشر "
      "سبعتاشر تمنتاشر تسعتاشر عشرين تلاتين أربعين خمسين ستين سبعين تمانين تسعين").split()
AR_HUNDREDS = "مية ميتين تلتمية ربعمية خمسمية ستمية سبعمية تمنمية تسعمية".split()
EN = ("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
      "seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety").split()
VALUES = list(range(1, 20)) + list(range(20, 100, 10))


def words(language):
    if language == "en":
        pairs = [("p", "Number"), ("c", "Counter")]
        pairs += [(f"n{v}", w) for v, w in zip(VALUES, EN)]
        return pairs + [(f"h{i}", f"{EN[i - 1]} hundred") for i in range(1, 10)]
    pairs = [("p", "رقم"), ("c", "شباك")]
    pairs += [(f"n{v}", w) for v, w in zip(VALUES, AR)]
    pairs += [(f"h{i}", w) for i, w in enumerate(AR_HUNDREDS, 1)]
    return pairs + [(f"a{v}", "و" + w) for v, w in zip(VALUES, AR)]
