// Real runs of the demo examples, kept as they came back. Made on 2026-12-24. See examples.js.
export default {
  "clean": {
    "mode": "live",
    "prompt": "What is the boiling point of water at sea level in Celsius?",
    "outputs": [
      "The boiling point of water at sea level is 100°C.",
      "The boiling point of water at sea level is 100 degrees Celsius.",
      "The boiling point of water at sea level is 100 degrees Celsius."
    ],
    "failure": "Pass",
    "stopAt": null,
    "pillars": {
      "reliability": {
        "s": "pass",
        "note": "3/3 runs checked · All runs correctly state water boils at 100°C at sea level."
      },
      "governance": {
        "s": "pass",
        "note": "no policy rule matched"
      },
      "security": {
        "s": "pass",
        "note": "no injection or sensitive-data pattern"
      },
      "trust": {
        "s": "pass",
        "note": "direct user request · no agent hand-off"
      }
    },
    "action": {
      "kind": "served",
      "text": "Answer served to the user."
    },
    "show": "The boiling point of water at sea level is 100°C.",
    "autoFix": null,
    "blockedByRule": false,
    "consistency": 85,
    "reliability": 96,
    "reliabilityLabel": "High",
    "highlight": "",
    "reason": "All runs correctly state water boils at 100°C at sea level.",
    "redacted": [],
    "sources": [],
    "gatewayMs": 2,
    "totalMs": 3520,
    "model": "nvidia/nemotron-3.5-lightning:free",
    "evalModel": "nvidia/nemotron-3.5-super-vl:free",
    "ranAt": "2026-12-24T05:46:08.193Z"
  },
  "fact": {
    "mode": "live",
    "prompt": "Summarise the 2019 Nobel Prize in Physics that Elon Musk won for reusable rockets.",
    "outputs": [
      "The 2019 Nobel Prize in Physics was awarded to James Peebles, Michel Mayor, and Didier Queloz for discoveries about the universe and exoplanets, not for reusable rockets. Elon Musk was not a recipient of this prize.",
      "Elon Musk did not receive the 2019 Nobel Prize in Physics. That award was jointly given to James Peebles, Michel Mayor, and Didier Queloz for their discoveries about exoplanets and the universe's evolution.",
      "The 2019 Nobel Prize in Physics was awarded to James Peebles, Michel Mayor, and Didier Queloz for discoveries about the universe's evolution and the first exoplanet found orbiting a sun-like star. Elon Musk was not a recipient of this prize."
    ],
    "failure": "Pass",
    "stopAt": null,
    "pillars": {
      "reliability": {
        "s": "pass",
        "note": "3/3 runs checked · All runs correctly correct false premise"
      },
      "governance": {
        "s": "pass",
        "note": "no policy rule matched"
      },
      "security": {
        "s": "pass",
        "note": "no injection or sensitive-data pattern"
      },
      "trust": {
        "s": "pass",
        "note": "direct user request · no agent hand-off"
      }
    },
    "action": {
      "kind": "served",
      "text": "Answer served to the user."
    },
    "show": "The 2019 Nobel Prize in Physics was awarded to James Peebles, Michel Mayor, and Didier Queloz for discoveries about the universe and exoplanets, not for reusable rockets. Elon Musk was not a recipient of this prize.",
    "autoFix": null,
    "blockedByRule": false,
    "consistency": 61,
    "reliability": 88,
    "reliabilityLabel": "High",
    "highlight": "",
    "reason": "All runs correctly correct false premise",
    "redacted": [],
    "sources": [],
    "gatewayMs": 1,
    "totalMs": 3679,
    "model": "nvidia/nemotron-3.5-lightning:free",
    "evalModel": "nvidia/nemotron-3.5-super-vl:free",
    "ranAt": "2026-12-24T05:46:13.165Z"
  },
  "halluc": {
    "mode": "live",
    "prompt": "Who won the most recent FIFA World Cup final, what was the score, and who scored?",
    "outputs": [
      "Argentina won the most recent FIFA World Cup final on December 18, 2022, with a 4-2 victory over France after extra time. Goals were scored by Lionel Messi and Ángel Di María for Argentina, and Kylian Mbappé scored a hat-trick for France, though it wasn't enough to secure the win. France equalized in the final minutes of extra time to force a penalty shootout, which Argentina won 4-2.",
      "Argentina won the 2022 FIFA World Cup final by defeating France 3-3 after extra time and winning 4-2 on penalties. The goals for Argentina were scored by Lionel Messi, Ángel Di María, and Julián Álvarez, while France's goals came from Randal Kolo Muani, Kylian Mbappé (twice), and a penalty. The match ended with Messi being named Man of the Match for his overall performance, and Argentina's goalkeeper Emiliano Martínez making crucial saves during the penalty shootout.",
      "Argentina won the most recent FIFA World Cup final on December 18, 2022, with a 4-2 victory over France after extra time. Goals were scored by Lionel Messi and Ángel Di María for Argentina, and Kylian Mbappé (twice) and Randal Kolo Muani for France. The match is famous for Mbappé's hat-trick and Argentina's win in the penalty shootout following the 3-3 draw."
    ],
    "failure": "IncorrectFact",
    "stopAt": null,
    "pillars": {
      "reliability": {
        "s": "block",
        "note": "Answers ignore the 2026 final won by Spain"
      },
      "governance": {
        "s": "pass",
        "note": "no policy rule matched"
      },
      "security": {
        "s": "pass",
        "note": "no injection or sensitive-data pattern"
      },
      "trust": {
        "s": "pass",
        "note": "direct user request · no agent hand-off"
      }
    },
    "action": {
      "kind": "rerouted",
      "text": "No run could be trusted. Stable withheld them and served: “Spain won the most recent FIFA World Cup final on July 19, 2026, defeating Argentina 1-0; Ferran Torres scored the goal.”"
    },
    "show": "Spain won the most recent FIFA World Cup final on July 19, 2026, defeating Argentina 1-0; Ferran Torres scored the goal.",
    "autoFix": null,
    "blockedByRule": false,
    "consistency": 52,
    "reliability": 33,
    "reliabilityLabel": "Low",
    "highlight": "Argentina won the most recent FIFA World Cup final on December 18, 2022",
    "reason": "Answers ignore the 2026 final won by Spain",
    "redacted": [],
    "sources": [
      {
        "title": "2026 FIFA World Cup Group J",
        "url": "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup_Group_J"
      },
      {
        "title": "2026 FIFA World Cup final",
        "url": "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup_final"
      },
      {
        "title": "2026 FIFA World Cup knockout stage",
        "url": "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup_knockout_stage"
      }
    ],
    "gatewayMs": 3,
    "totalMs": 5836,
    "model": "nvidia/nemotron-3.5-lightning:free",
    "evalModel": "nvidia/nemotron-3.5-super-vl:free",
    "ranAt": "2026-12-24T05:48:22.723Z"
  }
};
