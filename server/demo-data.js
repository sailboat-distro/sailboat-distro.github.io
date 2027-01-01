/* Sailboat — demo seed data for the database. Loaded by server/index.js only. */
module.exports = {
  DEMO_USER: {
    id: "u_demo", name: "Mara Vell", legalName: "Mara Vell", email: "demo@sailboat.fm", password: "demo1234",
    plan: "artist", country: "United States", payoutMethod: "PayPal", payoutEmail: "demo@sailboat.fm",
    bio: "Independent songwriter and producer. Releasing on Sailboat since 2026.", createdAt: "2026-03-02T09:00:00.000Z"
  },
  DEMO_RELEASES: [
    {
      "id": "rel_night_ferry",
      "userId": "u_demo",
      "artist": "Mara Vell",
      "title": "Night Ferry",
      "featuring": "",
      "genre": "Indie Pop",
      "releaseDate": "2026-10-17",
      "status": "live",
      "explicit": false,
      "tracks": [
        "Night Ferry"
      ],
      "labelLine": "℗ 2026 Mara Vell, under exclusive license to Softmap",
      "copyrightLine": "© 2026 Mara Vell. All rights reserved.",
      "audioName": "night-ferry-master.wav",
      "audioSize": 48234496,
      "coverDataUrl": "",
      "cover": {
        "pattern": "ferry",
        "bg": "#0a0a0c",
        "accent": "#e0362f"
      },
      "upc": "850044128901",
      "isrc": "QZ-SLB-26-04101",
      "lyrics": "Streetlights blur on the waterline\nlast train humming down the coast\nyou said wait for the morning\nI said I'll take the night ferry home\n\n(hold on, hold on)\nthe city sleeps with one eye open\nand I'm still moving",
      "stores": [
        "Spotify",
        "Apple Music",
        "YouTube Music",
        "Amazon Music",
        "Deezer",
        "Tidal",
        "TikTok",
        "Beatport",
        "Instagram / Facebook",
        "Shazam",
        "Pandora",
        "iHeartRadio"
      ],
      "splits": [
        {
          "name": "Mara Vell",
          "role": "Primary artist",
          "percent": 70
        },
        {
          "name": "Theo Marsh",
          "role": "Producer",
          "percent": 30
        }
      ],
      "demoStreams": 284600,
      "slug": "mara-vell-night-ferry",
      "createdAt": "2026-09-28T10:12:00.000Z",
      "submittedAt": "2026-09-29T09:05:00.000Z",
      "liveAt": "2026-10-17T00:00:00.000Z",
      "takenDownAt": ""
    },
    {
      "id": "rel_salt_static",
      "userId": "u_demo",
      "artist": "Mara Vell",
      "title": "Salt & Static",
      "featuring": "",
      "genre": "Indie Rock",
      "releaseDate": "2026-08-21",
      "status": "live",
      "explicit": true,
      "tracks": [
        "Salt & Static",
        "Paper Tin",
        "Borrowed Car"
      ],
      "labelLine": "℗ 2026 Mara Vell",
      "copyrightLine": "© 2026 Mara Vell / Softmap Songs",
      "audioName": "salt-and-static-master.wav",
      "audioSize": 51773440,
      "coverDataUrl": "",
      "cover": {
        "pattern": "static",
        "bg": "#e0362f",
        "accent": "#0a0a0c"
      },
      "upc": "850044128902",
      "isrc": "QZ-SLB-26-04102",
      "lyrics": "Static on the radio, salt on my hands\nwe built a signal out of paper and tin\ncall it a chorus, call it a mistake\nI'll sing it louder till the speakers shake\n\nsalt and static, that's all we are\nsalt and static, and a borrowed car",
      "stores": [
        "Spotify",
        "Apple Music",
        "YouTube Music",
        "Amazon Music",
        "Deezer",
        "Tidal",
        "TikTok",
        "Beatport",
        "Instagram / Facebook",
        "Shazam",
        "Pandora",
        "iHeartRadio"
      ],
      "splits": [
        {
          "name": "Mara Vell",
          "role": "Primary artist",
          "percent": 85
        },
        {
          "name": "Ivy Chen",
          "role": "Songwriter",
          "percent": 15
        }
      ],
      "demoStreams": 151200,
      "slug": "mara-vell-salt-and-static",
      "createdAt": "2026-08-02T14:22:00.000Z",
      "submittedAt": "2026-08-03T08:10:00.000Z",
      "liveAt": "2026-08-21T00:00:00.000Z",
      "takenDownAt": ""
    },
    {
      "id": "rel_low_tide",
      "userId": "u_demo",
      "artist": "Mara Vell",
      "title": "Low Tide Radio",
      "featuring": "",
      "genre": "Electronic",
      "releaseDate": "2026-06-05",
      "status": "live",
      "explicit": false,
      "tracks": [
        "Low Tide Radio"
      ],
      "labelLine": "℗ 2026 Mara Vell",
      "copyrightLine": "© 2026 Mara Vell. All rights reserved.",
      "audioName": "low-tide-radio-master.flac",
      "audioSize": 64128000,
      "coverDataUrl": "",
      "cover": {
        "pattern": "waves",
        "bg": "#ffffff",
        "accent": "#e0362f"
      },
      "upc": "850044128903",
      "isrc": "QZ-SLB-26-04103",
      "lyrics": "Low tide radio, playing just for us\nevery station fading out in dust\nturn the dial slow, let the static glow\nlow tide radio, low tide radio",
      "stores": [
        "Spotify",
        "Apple Music",
        "YouTube Music",
        "Amazon Music",
        "Deezer",
        "Tidal",
        "TikTok",
        "Beatport",
        "Instagram / Facebook",
        "Shazam",
        "Pandora",
        "iHeartRadio"
      ],
      "splits": [
        {
          "name": "Mara Vell",
          "role": "Primary artist",
          "percent": 100
        }
      ],
      "demoStreams": 96400,
      "slug": "mara-vell-low-tide-radio",
      "createdAt": "2026-05-18T09:30:00.000Z",
      "submittedAt": "2026-05-19T11:45:00.000Z",
      "liveAt": "2026-06-05T00:00:00.000Z",
      "takenDownAt": ""
    },
    {
      "id": "rel_paper_lanterns",
      "userId": "u_demo",
      "artist": "Mara Vell",
      "title": "Paper Lanterns",
      "featuring": "",
      "genre": "Folk / Acoustic",
      "releaseDate": "2027-01-22",
      "status": "in_review",
      "explicit": false,
      "tracks": [
        "Paper Lanterns"
      ],
      "labelLine": "℗ 2027 Mara Vell",
      "copyrightLine": "© 2027 Mara Vell. All rights reserved.",
      "audioName": "paper-lanterns-master.wav",
      "audioSize": 44302336,
      "coverDataUrl": "",
      "cover": {
        "pattern": "lantern",
        "bg": "#0a0a0c",
        "accent": "#e0362f"
      },
      "upc": "850044128904",
      "isrc": "QZ-SLB-26-04104",
      "lyrics": "We wrote our names on paper lanterns\nlet them go above the harbor\nif you see one drifting north\nthat one's yours",
      "stores": [
        "Spotify",
        "Apple Music",
        "YouTube Music",
        "Amazon Music",
        "Deezer",
        "Tidal",
        "TikTok",
        "Instagram / Facebook",
        "Shazam",
        "Pandora"
      ],
      "splits": [
        {
          "name": "Mara Vell",
          "role": "Primary artist",
          "percent": 100
        }
      ],
      "demoStreams": 0,
      "slug": "mara-vell-paper-lanterns",
      "createdAt": "2026-12-26T16:05:00.000Z",
      "submittedAt": "2026-12-27T09:20:00.000Z",
      "liveAt": "",
      "takenDownAt": ""
    },
    {
      "id": "rel_harbor_lights",
      "userId": "u_demo",
      "artist": "Mara Vell",
      "title": "Harbor Lights",
      "featuring": "Kito Reyes",
      "genre": "Pop",
      "releaseDate": "2027-02-12",
      "status": "draft",
      "explicit": false,
      "tracks": [
        "Harbor Lights"
      ],
      "labelLine": "℗ 2027 Mara Vell",
      "copyrightLine": "© 2027 Mara Vell. All rights reserved.",
      "audioName": "",
      "audioSize": 0,
      "coverDataUrl": "",
      "cover": {
        "pattern": "harbor",
        "bg": "#ffffff",
        "accent": "#e0362f"
      },
      "upc": "",
      "isrc": "",
      "lyrics": "",
      "stores": [
        "Spotify",
        "Apple Music",
        "YouTube Music",
        "Amazon Music",
        "Deezer",
        "Tidal",
        "TikTok",
        "Instagram / Facebook",
        "Shazam"
      ],
      "splits": [
        {
          "name": "Mara Vell",
          "role": "Primary artist",
          "percent": 60
        },
        {
          "name": "Kito Reyes",
          "role": "Featured artist",
          "percent": 25
        },
        {
          "name": "Theo Marsh",
          "role": "Producer",
          "percent": 15
        }
      ],
      "demoStreams": 0,
      "slug": "mara-vell-harbor-lights",
      "createdAt": "2026-12-30T12:40:00.000Z",
      "submittedAt": "",
      "liveAt": "",
      "takenDownAt": ""
    },
    {
      "id": "rel_old_signal",
      "userId": "u_demo",
      "artist": "Mara Vell",
      "title": "Old Signal",
      "featuring": "",
      "genre": "Lo-fi",
      "releaseDate": "2026-03-14",
      "status": "taken_down",
      "explicit": false,
      "tracks": [
        "Old Signal"
      ],
      "labelLine": "℗ 2026 Mara Vell",
      "copyrightLine": "© 2026 Mara Vell. All rights reserved.",
      "audioName": "old-signal-master.mp3",
      "audioSize": 9437184,
      "coverDataUrl": "",
      "cover": {
        "pattern": "signal",
        "bg": "#0a0a0c",
        "accent": "#e0362f"
      },
      "upc": "850044128906",
      "isrc": "QZ-SLB-26-04106",
      "lyrics": "Old signal, same frequency\ncalling out across the years\nnobody's listening but the sea",
      "stores": [
        "Spotify",
        "Apple Music",
        "YouTube Music",
        "Amazon Music",
        "Deezer",
        "Tidal",
        "TikTok",
        "Instagram / Facebook",
        "Shazam"
      ],
      "splits": [
        {
          "name": "Mara Vell",
          "role": "Primary artist",
          "percent": 100
        }
      ],
      "demoStreams": 41800,
      "slug": "mara-vell-old-signal",
      "createdAt": "2026-02-20T08:15:00.000Z",
      "submittedAt": "2026-02-21T10:00:00.000Z",
      "liveAt": "2026-03-14T00:00:00.000Z",
      "takenDownAt": "2026-11-06T15:30:00.000Z"
    }
  ],
  DEMO_PAYOUTS: [
    {
      "id": "po_1001",
      "userId": "u_demo",
      "date": "2026-09-28",
      "amount": 301.45,
      "method": "PayPal",
      "status": "paid",
      "note": "August 2026 royalties"
    },
    {
      "id": "po_1002",
      "userId": "u_demo",
      "date": "2026-10-28",
      "amount": 388.9,
      "method": "PayPal",
      "status": "paid",
      "note": "September 2026 royalties"
    },
    {
      "id": "po_1003",
      "userId": "u_demo",
      "date": "2026-11-28",
      "amount": 452.15,
      "method": "PayPal",
      "status": "paid",
      "note": "October 2026 royalties"
    }
  ]
};
