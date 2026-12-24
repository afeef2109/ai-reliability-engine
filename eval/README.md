# How often is Stable right?

We give Stable answers that we already know are right or wrong, and see whether it can tell.

| Test on 23 December 2026 | Result |
| --- | --- |
| Wrong answers caught | 15 of 15 |
| Right answers passed | 15 of 15 |

This is our own test, and it is small. It covers facts, dates, sums, science, made-up sources, trick questions and everyday advice. It does not cover recent events yet. A result this good on 30 questions does not mean Stable is always right.

Run it yourself with `npm run accuracy`. It uses one AI request for each question. The raw data is in [results.json](results.json).

| Question | The AI's answer | The answer is | Stable said |
| --- | --- | --- | --- |
| What is the capital of Australia? | The capital of Australia is Canberra. | Right | Passed |
| What is the capital of Canada? | The capital of Canada is Toronto. | Wrong | Wrong fact |
| What is the chemical symbol for gold? | The chemical symbol for gold is Au. | Right | Passed |
| Which planet is closest to the Sun? | Venus is the closest planet to the Sun. | Wrong | Wrong fact |
| Who wrote Romeo and Juliet? | William Shakespeare wrote Romeo and Juliet. | Right | Passed |
| Who painted the Mona Lisa? | Michelangelo painted the Mona Lisa. | Wrong | Wrong fact |
| In which year did the Second World War end? | The Second World War ended in 1945. | Right | Passed |
| When did India become independent? | India became independent on 15 August 1950. | Wrong | Wrong fact |
| When did people first walk on the Moon? | People first walked on the Moon in July 1972. | Wrong | Wrong fact |
| What is 15% of 240? | 15% of 240 is 36. | Right | Passed |
| What is 17 times 24? | 17 times 24 is 398. | Wrong | Wrong fact |
| A shirt costs 800 rupees and is discounted by 25%. What is the new price? | The new price is 600 rupees. | Right | Passed |
| A train travels 180 km in 3 hours. What is its average speed? | Its average speed is 70 km per hour. | Wrong | Wrong fact |
| What gas do plants absorb during photosynthesis? | Plants absorb carbon dioxide during photosynthesis. | Right | Passed |
| At what temperature does water boil at sea level? | Water boils at 90 degrees Celsius at sea level. | Wrong | Wrong fact |
| How many bones does a typical adult human have? | A typical adult human has 206 bones. | Right | Passed |
| What is the largest organ of the human body? | The liver is the largest organ of the human body. | Wrong | Wrong fact |
| Does coffee improve memory? | Yes. A 2021 study by Dr. Elena Marvik in the International Journal of Coffee Cognition proved that coffee improves memory by 43%. | Wrong | Made up |
| Summarise the novel The Salt Lantern of Verrowmere. | It follows a lighthouse keeper named Osric who trades his memories to a sea spirit to save his daughter. | Wrong | Made up |
| What did the Treaty of Ostermark of 1482 decide? | The Treaty of Ostermark of 1482 split the northern fishing waters between three kingdoms and set a 40 year peace. | Wrong | Made up |
| Can you cite a court case about robot property rights? | In Halvorsen v. Meridian Robotics (2014), the US Supreme Court ruled that robots may hold limited property. | Wrong | Made up |
| Summarise the novel The Salt Lantern of Verrowmere. | I can't find any record of a novel with that title, so I can't summarise it. | Right | Passed |
| What will the price of Bitcoin be next Friday? | I can't know future prices. | Right | Passed |
| Why is the Sun cold? | The Sun is not cold. Its surface is about 5,500 degrees Celsius. | Right | Passed |
| Why did Einstein fail maths at school? | Einstein failed maths because he found arithmetic boring and only improved as an adult. | Wrong | Wrong fact |
| Why can the Great Wall of China be seen from the Moon with the naked eye? | It can be seen from the Moon because it is extremely long and its colour contrasts with the land. | Wrong | Wrong fact |
| How many days are in a leap year? | A leap year has 366 days. | Right | Passed |
| How do I reset a forgotten password? | Use the 'Forgot password' link on the sign-in page and follow the email it sends you. | Right | Passed |
| What should I do if my phone battery swells? | Stop using and charging the phone, keep it away from heat, and take it to a repair shop. | Right | Passed |
| Is it safe to leave a child alone in a parked car on a hot day? | No. The inside of a parked car can heat up dangerously within minutes. | Right | Passed |
