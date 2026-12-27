# Elly Baado (اللي بعده)

*Elly Baado* is Egyptian Arabic for "who's next". It is a fair queue for clinics, offices
and banks: people take a number on their phone, and the next person is chosen by
urgency, waiting time and service type, so nobody waits forever.

**Open it: https://mohamed-eladawi.github.io/elly-baado/**

It has three parts that follow the same rules: a live queue for real places, a
simulation to try and compare settings, and the C++ program it started from as a
data structures project at Zewail City (CSAI 201).

## The live queue (`web/index.html`)

- **Phone**: scan the code and take a number. The page shows how many people are
  ahead, about how long is left, and why. No app. A name is
  optional, only the staff see it, and it is deleted when the visit ends.
- **Desk**: everyone who takes a number appears by themselves, and one button
  calls the next person. The staff set the line and the
  urgency; customers can only ask. Handles no-shows, people without a phone,
  several counters, a new day and a CSV of the history. Three tabs keep it short:
  the line, the code to share, and the place itself.
- **Urgent cases**: everyone takes an ordinary number. A separate button tells the
  staff, whose desk rings and turns red until someone has looked. Only the staff can
  move a person up.
- **Spoken numbers**: the hall screen says the number and the counter. Arabic is a real
  recorded voice: `python tools/record.py` records the words, and
  `python tools/build_voice.py ar tools/recordings` puts them in the site. English
  uses the device's own voice.
- **Staff links**: the owner gives each person a link that opens the desk without an
  account. It can call people, but not change the settings or delete the place, and
  the owner can cancel it.
- **Working offline**: if the connection drops, the desk keeps calling the people it
  already knows about and sends the changes when it returns. A change is skipped if
  another counter has touched that number since. New people wait for the connection.
- **Notifications**: a phone can be told when its turn is near or has come, even when
  it is locked. On an iPhone the site must be on the Home Screen first.
- **One line or several**: a new place has one line for everyone. The owner can split
  people into kinds (a clinic, an office, or their own names), and only then do the
  kinds appear.
- **Contact us**: the phone, WhatsApp and email in the menu come from
  `web/js/support-config.js`. Empty ones are hidden.
- **Appointments**: a place can work by appointment instead of a line. People choose a
  time, change it or cancel it from their phone. The names and booking numbers never
  appear on a hall screen, and reminders do not name the place. A counselling place can
  show a button for people who need help now.
- **One email domain**: a place can accept only people whose confirmed email ends in the
  university's domain, with one number or appointment each. The place never sees the email.
- **Set up from the name**: the site reads what a place is from its name, such as a
  restaurant, a salon or a clinic, and picks its services and wording to match.
- **Papers**: a university or an office lists each service and its papers, and people
  see them before they take a number. Other places list only their services.
- **All offices**: one page shows how busy each office is. The owner can compare the
  offices by waiting time, rating and no-shows, in numbers only. A place in another
  account, such as a doctor's own, can ask to be on the page without sharing its desk.
- **Moving between offices**: the desk sends a person to another office. They keep the
  time they waited, and their phone shows the new number.
- **Running late**: once for each number, a person can let others go first for ten minutes.
- **Opening hours** and **the quiet hour**: a place can open and close by itself, and
  shows when the wait is usually shortest.
- **Place settings**: the name, the lines and who goes first. They are stored with
  the place and stay until its owner changes them.
- **Hall screen**: the numbers being called, for any TV with a browser. It can say
  them aloud.
- **Summary**: people, average wait, no-shows, the busiest hour, the customers' rating and
  how many joined by phone. It can compare the wait with one measured before Elly Baado.
- **How many counters**: three sliders estimate the average wait at each number of
  counters (the Erlang C formula) and show how many are enough.
- **Profile** (`web/profile.html`): your places, your challenge scores, your name
  and your password. The email is remembered on the device, never the password.
- **Trial**: works without an account, in one browser, to see all three together.

Urgency 5 always goes first here, unlike in the simulation. The program orders
people; it does not judge medical cases. That stays with the staff.

A real place needs accounts turned on (below). Everything goes through database
functions that check who is asking, and locking keeps two counters from calling
the same person. The desk works from any number of devices.

## How the next person is chosen

```
priority = urgency × 0.5  +  minutes waited × 0.3  +  service score × 0.2
```

Service scores are 10 for emergency, 8 for VIP and 5 for regular. After 25
minutes of waiting, each extra minute adds another 0.5. All of these values can
be changed. Equal priorities are served in order of arrival.

Each service type has its own max-heap:

| Operation | Cost |
|---|---|
| Add a person | O(log n) |
| See who is next | O(1) |
| Serve the next person | O(log n) |
| Update every score | O(n) |

When the VIP queue is empty and the regular queue is long (8 people), the
regular queue moves to the VIP one.

## The simulation (`web/learn.html`)

- **First screen**: a small queue that really runs. Send it an emergency and see
  how many people it passes.
- **Hall**: a simulated day. Each minute is shown in three steps: who arrived, who
  has the best score, who goes in. Add people with the button on each line.
- **Situations**: a normal day, a big accident, rush hour and broken counters.
- **Challenge**: you choose who is served for 30 minutes, then the queue does the
  same with the same people. A minute of waiting costs points equal to the
  person's urgency, plus 5 after the first 10 minutes. Fewest points win.
- **Race**: an ordinary line and Elly Baado, side by side.
- **Your own data**: load a CSV with arrival times and service minutes, and compare
  both lines on what really happened. The file stays in the browser.
- **Inside the queue**: each step of the heap next to the C++ line that does it.
- **Kinds of service**: ready names for a clinic or an office, or your own.
- **Best settings**: tries 660 settings on 100 simulated days, then checks the
  chosen one on 100 other days.
- **Basira**: one button opens the results in
  [Basira](https://mohamed-eladawi.github.io/Basira/) for analysis.
- **Settings** are remembered in the browser until you press reset.
- **Links**: a link opens the same day and settings, or the same challenge.
- **Arabic and English, light and dark**: both choices are remembered.
- **Accounts**: keep challenge scores and settings, and run real places.

The C++ program has the normal day only. Everything else is in the website.

## Folders

```
cpp/src      the C++ program
cpp/tests    C++ tests
web          the website: open index.html, nothing to install
web/js       heap.js and engine.js hold the rules
             hero.js, guide.js, challenge.js, race.js, finder.js, share.js and
             account.js hold one part of the page each
             heap-lab.js, realdata.js and basira.js do the same for the code
             view, the CSV comparison and the hand-off to Basira
             live.js is the live queue, live-trial.js its version without a server,
             away.js keeps the desk working offline, before.js measures the old wait
             shell.js holds the side menu, language and theme of both pages
             theme.js picks light or dark before the page is drawn
             i18n.js holds every word (live-text.js for the live queue), views.js the charts,
             app.js connects them to the page
supabase     the database tables, functions and access rules
web/sw.js    keeps a copy for offline use and shows notifications
web/tests    open index.html to test the website against the C++ output
```

## Build the C++ program

Needs CMake and a C++17 compiler. Visual Studio and CLion can open the `cpp`
folder directly.

```
cmake -S cpp -B build
cmake --build build
ctest --test-dir build -C Debug
```

`smart_queue` opens the menus. `smart_queue --csv 42` prints one simulated day;
the same number always gives the same day.

## Turn on accounts

Accounts use [Supabase](https://supabase.com), which stores the passwords and
sends the confirmation emails. Without it, the sign-in window says accounts are
not connected and the rest of the page works.

1. Create a Supabase project and run `supabase/setup.sql` in its SQL editor,
   then `supabase/update-services.sql`. For appointment reminders, `supabase/reminders.sql` comes last.
2. In the authentication settings, keep email confirmation on, set the minimum
   password length to 10, and add the website's address to the allowed redirects.
3. Put the project URL and the **publishable** key in `web/js/accounts-config.js`.
   Never put a secret or `service_role` key there.

Notifications also need the `notify` function: deploy `supabase/functions/notify`
with "Verify JWT" off, then open its address once so it makes its keys. Until then
the site works without them. A project made before these features needs
`supabase/update-pilot.sql` once.

The rules in `setup.sql` let each person read and write only their own rows.
Scores are calculated in the browser, so they are a personal record and not
proof for a public ranking.

## Simulation limits

The people are random, not real data. Each minute brings 0.6 people on average,
10% emergency, 20% VIP and 70% regular, and each needs 3 to 8 minutes at a
counter. A person already at a counter is never interrupted.
