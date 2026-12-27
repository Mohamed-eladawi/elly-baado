// Tells phones that their turn is near or has come. The desk calls this after each
// change. It takes nothing from the caller: the database says who is due, once each,
// so an extra call does nothing. Deploy it with "Verify JWT" off.
import postgres from "npm:postgres@3.4.7";
import { makeKeys, send } from "./webpush.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
// Notification services want a way to reach the sender. This is the project's own address.
const contact = Deno.env.get("SUPABASE_URL")!;
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

// Restaurants, salons and clinics have tables, chairs and rooms. The ticket page says which.
// web/js/place-kind.js has the full list of words.
const noCounter = (place) => /مطعم|كافيه|كافي|كافتيريا|قهوة|صالون|حلاق|كوافير|عيادة|مستشف|دكتور|restaurant|cafe|coffee|salon|barber|clinic|hospital/i.test(place);

const words = {
  ar: {
    called: (x) => ({ title: `دورك جه: رقم ${x.number}`, body: noCounter(x.place) ? `اتفضل في ${x.place}. افتح تذكرتك تعرف تروح فين.` : `اتفضل على شباك ${x.counter} في ${x.place}` }),
    near: (x) => ({ title: `دورك قرّب: رقم ${x.number}`, body: `${["إنت اللي بعده", "قدامك شخص واحد", "قدامك شخصين"][x.ahead]} في ${x.place}. ارجع دلوقتي.` }),
    // Appointments never name the place, because others may see the screen.
    soon: (x) => ({ title: "عندك ميعاد قريب", body: `الساعة ${x.at_time}` }),
    cancelled: (x) => ({ title: "ميعادك اتلغى", body: `ميعاد الساعة ${x.at_time} اتلغى. افتح الموقع واختار ميعاد تاني.` }),
  },
  en: {
    called: (x) => ({ title: `It is your turn: number ${x.number}`, body: noCounter(x.place) ? `Come in to ${x.place}. Your ticket says where to go.` : `Go to counter ${x.counter} at ${x.place}` }),
    near: (x) => ({ title: `Almost your turn: number ${x.number}`, body: `${["You are next", "1 person ahead of you", "2 people ahead of you"][x.ahead]} at ${x.place}. Come back now.` }),
    soon: (x) => ({ title: "You have an appointment soon", body: `At ${x.at_time}` }),
    cancelled: (x) => ({ title: "Your appointment was cancelled", body: `The one at ${x.at_time}. Open the site to choose another time.` }),
  },
};

async function siteKeys() {
  const read = () => sql`select public_key as "publicKey", private_key as "privateKey" from private.push_keys`;
  const [kept] = await read();
  if (kept) return kept;
  const made = await makeKeys();
  await sql`insert into private.push_keys (public_key, private_key) values (${made.publicKey}, ${sql.json(made.privateKey)}) on conflict do nothing`;
  return (await read())[0];
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  try {
    const keys = await siteKeys(), due = [...await sql`select * from private.due_notices()`, ...await sql`select * from private.due_reminders()`];
    await Promise.all(due.map(async (x) => {
      const message = JSON.stringify({ ...words[x.lang][x.kind](x), code: x.code });
      const answer = await send(x, message, keys, contact).catch(() => null);
      if (answer?.status === 404 || answer?.status === 410) {
        if (x.booking_id) await sql`delete from private.booking_watchers where booking_id = ${x.booking_id}`;
        else await sql`delete from private.watchers where ticket_id = ${x.ticket_id}`;
      }
      else if (!answer?.ok) console.error("Not sent", answer?.status ?? "no answer");
    }));
    return Response.json({ sent: due.length }, { headers });
  } catch (error) {
    console.error(error);
    return Response.json({ sent: 0 }, { status: 500, headers });
  }
});
