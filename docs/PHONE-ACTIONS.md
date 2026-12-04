# Opening apps, email and documents

What Jarvis can do with your phone, and what no web app can do with your phone.

## The hard limit, first

Jarvis is a web app. The operating system runs it in a sandbox. That means:

**It can:**
- Hand a link to the OS, which opens the matching app — Gmail, Maps, WhatsApp, Word
- Open an app with content already filled in: an email draft, a WhatsApp message, a phone number
- Hand text and files to any app through the system share sheet
- Generate a real Word document and pass it to Word, Docs or Files
- Ask the hub to send an email with your phone untouched
- Trigger an iOS Shortcut, which *can* do on-device automation Jarvis cannot

**It cannot, ever:**
- See or control an app after it opens
- Tap buttons, fill forms or read the screen in Gmail, Word or anything else
- Send an email directly from the browser
- Do any of it while the phone is locked or the app is closed

That last group is not missing work. It is forbidden by iOS and Android to every
website, and the alternative — an app with accessibility-level control of your
phone — is not something to install for a side project.

**The bridge for real on-device automation is Shortcuts (iPhone).** A Shortcut
*can* send mail, file documents, toggle settings and chain apps. Jarvis can
trigger one by name, so anything you can build there, you can say to Jarvis.

---

## Opening apps

The **Apps** tab holds tiles. Tap one to open it; long-press to remove it.

Or just say it: **"open Gmail"**, "launch Spotify", "go to Maps".

Tiles use `https://` links on purpose. A universal link opens the installed app
and falls back to the website when the app is missing, where a custom scheme
like `spotify:` fails silently on a phone that does not have it. Custom schemes
are still accepted when you add an app by hand — some apps have nothing else.

> On iPhone, a link opened from a home-screen app sometimes lands in an in-app
> browser instead of the real app. That is iOS deciding, not a setting here.

---

## People, email and messages

Add people under **Apps → People**, with the country code on the phone number
(`+971 50 123 4567`) so WhatsApp and calls work.

Then:

| Say this | What happens |
|---|---|
| `email Nassima` | Draft sheet, addressed |
| `email Nassima about the interview` | Draft sheet, addressed, subject filled |
| `email Nassima about pay saying thank you` | Addressed, subject and body filled |
| `text Mum saying running late` | Messages opens with the text ready |
| `whatsapp Nassima saying on my way` | WhatsApp opens with the message ready |
| `call Mum` | Dials |
| `directions to Baniyas East` | Maps opens |

### The two ways to send mail, which are genuinely different

**Compose** (always available, no setup) builds a `mailto:` link. Your mail app
opens with everything filled in and **you tap send**. Works on any phone.

**Send through the hub** (optional) calls a Home Assistant notify entity. The
mail goes out from the hub — your phone is not involved, so this is the only
path that works unattended.

To set it up: Home Assistant → add the **SMTP** integration → add a recipient.
Then Settings → *Send email through the hub* → **Find mine**.

Two things to know about it:

- **The recipient is fixed by the hub, not by you per message.** Home Assistant
  removed YAML recipients; each recipient is now its own notify entity, set up
  in the SMTP integration. When you tick *Send now through the hub*, the To
  field is ignored. For arbitrary recipients, use Compose, or route through n8n.
- Plain text only. HTML and attachments need `smtp.send_message`, which this
  does not call.

---

## Documents

**Apps → Documents → New** writes a real `.docx` and hands it to your phone.
Where phone sharing is available you get the share sheet — pick Word, Docs,
Mail, anywhere. Otherwise it downloads and you open it from Files.

A line starting with `#` or `##` becomes a bold heading. Everything else is a
paragraph.

The file is assembled in the browser, by hand, because the app's
Content-Security-Policy blocks third-party script and no library can be loaded.
It is a genuine Word file, not a renamed `.txt`.

**"Open in Word" from a link** needs the document already hosted at an `http://`
or `https://` address — Microsoft's URI scheme accepts nothing else. A file on
your phone cannot be handed to Word that way; share it instead.

---

## Shortcuts (iPhone only)

Say **"run shortcut Morning Routine"** and Jarvis opens that Shortcut by name.

This is the escape hatch. Shortcuts can do the things this app cannot: send mail
without a tap, save files, change settings, drive other apps. Build it there,
trigger it here.

The shortcut's name must match exactly. Jarvis cannot tell whether it ran — the
OS gives no answer back.

---

## Putting actions inside skills

A skill step can be a phone action. **Skills → ⋯ → Add a phone action**, written
the way you would say it (`whatsapp Mum saying on my way`).

**Opening an app sends the phone to that app, so steps after it may never run.**
The step list marks any such step with *leaves the app* when it is not last. Put
device actions first and the launch last:

```
1. light.turn_off  light.living_room
2. lock.lock       lock.front_door
3. WhatsApp Mum                        <- last
```

---

## Where this leaves you

| Want | How | Needs |
|---|---|---|
| Open an app by voice | "open Gmail" | nothing |
| Draft an email, you send | "email Nassima about X" | a person with an email |
| Send mail with no tap | tick *Send through the hub* | HA + SMTP integration |
| Write a Word file | Documents → New | nothing |
| Anything else on-device | "run shortcut X" | iPhone, and you build the Shortcut |
| Control an app's screen | not possible | — |
