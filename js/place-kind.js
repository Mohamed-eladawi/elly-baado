// Works out what a place is from its name, so the owner is not asked and sees only what fits.
window.SQ = window.SQ || {};

(function () {
// Each word belongs to one kind of place. Words of four letters or more also match longer ones.
SQ.PLACE_WORDS = {
  food: "مطعم مطاعم كافيه كافي كافتيريا قهوه مقهي كشري بيتزا برجر شاورما مشويات مشاوي كبابجي حواوشي فول طعميه سمك اسماك ماكولات اكلات حلواني حلويات ترابيزه طاوله عصير عصاير ايسكريم مخبز فرن restaurant table cafe cafeteria coffee pizza burger grill kitchen bakery diner sushi",
  salon: "صالون حلاق حلاقه كوافير باربر تجميل بيوتي سبا barber barbershop salon hairdresser hair beauty spa nails",
  pharmacy: "صيدليه صيدليات اجزخانه pharmacy drugstore",
  clinic: "عياده عيادات مستشفي مستشفيات مستوصف دكتور دكتوره طبيب طبيبه طبي طبيه اسنان جلديه باطنه رمد نفسي نفسيه اشعه تحاليل معمل طواري clinic hospital doctor dr dentist dental medical psychology psychologist counselling counseling therapy wellness radiology",
  campus: "جامعه جامعات كليه كليات معهد مدرسه مدارس اكاديميه شوون شيون الطلبه الطلاب الخريجين خزنه university college faculty school academy campus student students alumni",
  office: "بنك بنوك مصلحه وزاره محكمه محافظه مرور جوازات بريد ضرايب تامينات سجل شهر حكومي حكوميه مكتب bank ministry court government municipality passport office",
  shop: "محل محلات سوبرماركت ماركت بقاله مكتبه موبايلات صيانه مغسله ورشه جراج ملابس ترزي جزار جزاره خضار shop store market supermarket bookshop repair laundry garage mobile butcher tailor",
};
const plain = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0655\u0670\u0640]/g, "")
  .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").split(/[^a-z\u0621-\u064a]+/).filter(Boolean);
const known = Object.entries(SQ.PLACE_WORDS).flatMap(([kind, words]) => words.split(" ").map((word) => [plain(word)[0], kind])).sort((a, b) => b[0].length - a[0].length);
const kindOf = (word) => {
  const forms = [word, word.replace(/^(وال|بال|لل|ال)/, "")];
  return known.find(([w]) => forms.some((f) => f === w || (w.length > 3 && f.startsWith(w))))?.[1];
};
// Arabic names start with what the place is ("مطعم الجامعة") and English ones end with it ("University Cafe").
SQ.placeKind = function (name, services = []) {
  const read = (text) => {
    const words = plain(text), arabic = words.filter((w) => /[\u0621-\u064a]/.test(w)).map(kindOf).find(Boolean);
    const latin = words.filter((w) => /[a-z]/.test(w)).map(kindOf).filter(Boolean);
    return arabic || latin.filter((k) => k !== "office").at(-1) || latin[0] || null;
  };
  return read(name) || services.map((s) => read(s.name)).find(Boolean) || null;
};
// People come to these for an appointment more often than to wait.
SQ.byAppointment = (name) => plain(name).some((w) => /^(ال)?(مواعيد|حجز|حجوزات|نفسي|نفسيه)$|^(appointments?|booking|counselling|counseling|therapy|psycholog)/.test(w));
// Food to collect, rather than a table.
SQ.toCollect = (service) => plain(service).some((w) => /^(ال)?(تيك|تيكاواي|اوردر|طلب|استلام|دليفري)$|^(take|takeaway|pickup|order|collect|delivery)$/.test(w));
})();
