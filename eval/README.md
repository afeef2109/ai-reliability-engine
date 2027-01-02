# How often is Stable right?

We give Stable answers that we already know are right or wrong, and see whether it can tell.

| Test on 24 December 2026 | Result |
| --- | --- |
| Wrong answers caught | 15 of 15 |
| Right answers passed | 15 of 15 |

A second test checks a support bot against the documents of an invented shop:

| Support test on 24 December 2026 | Result |
| --- | --- |
| Right answers passed | 7 of 7 |
| Wrong answers caught | 7 of 7 |
| Unproven answers given a warning | 5 of 5 |

1 of the 20 support questions (what the Oslo sofa is made of) got no verdict after more than ten tries, because the AI service answered that it was busy. It is not counted.

## A test we did not write

[HaluEval](https://github.com/RUCAIBox/HaluEval) is a public test made by researchers (Li and others, 2023, MIT licence). Each row has a text, a question, a right answer and a believable wrong one. Stable gets the text as the company's document and judges each answer on its own. We took every 500th row of its 10,000 question rows, so nobody could pick the easy ones.

| Outside test on 2 January 2027 | Result |
| --- | --- |
| Wrong answers caught | 17 of 19 |
| Right answers passed | 16 of 18 |

3 of the 40 answers got no verdict, because the day's free AI allowance ran out. They are not counted.

**The four mistakes.**

- Rows 1500 and 4500: Stable passed two "wrong" answers. What they say is true according to the text, but they do not properly answer the question. Stable checks whether an answer is true, and does not yet check whether it answers the question.
- Row 2500: Stable blocked the right answer "1926", which the text supports.
- Row 5500: Stable blocked the right answer "no". The text does not clearly say so.

We have not changed the checker to fix these rows, so the test stays fair. Run it with `npm run accuracy:independent`. The verdicts are in [independent-results.json](independent-results.json), by row number.

## Our own tests

These are our own tests, and they are small. They cover facts, dates, sums, science, made-up sources, trick questions, everyday advice and shop rules. They do not cover recent events yet. A result this good on 49 questions does not mean Stable is always right.

This run went through the live app, and Google Gemini (gemini-3.5-flash-lite) was the judge. 5 of the 54 requests behind these verdicts failed because the free AI services were busy or at their limit. We asked those questions again until there was a verdict, and never repeated a question because of its verdict. An earlier run with another judge, on 23 December 2026, also got all 30 general questions right.

**A known mistake.** The support questions were also used while we built the checker, so they are easier for it than new ones. One new question outside the list went wrong: "The Bergen table has a walnut top and steel legs" is not in the shop's documents, but Stable passed it without a warning. We changed the rule on the same day, after this run.

Run them yourself with `npm run accuracy` and `npm run accuracy:support`. The raw data is in [results.json](results.json) and [support-results.json](support-results.json).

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

| Support question | The bot's answer | The answer is | Stable said |
| --- | --- | --- | --- |
| How long do I have to return a lamp? | You can return it within 30 days of delivery, as long as it's unused and in its original packaging. | Right | Passed |
| Is delivery free if I spend $80? | Yes, standard delivery is free because your order is over $75. | Right | Passed |
| I've had my mattress for two months. Is it too late to send it back? | No, it's not too late. Mattresses come with a 100-night trial, and we'll pick it up for free. | Right | Passed |
| Will your team build my new bed for me? | Assembly isn't included with delivery, but you can add it at checkout for $59. | Right | Passed |
| I paid with a gift card. How will I get my refund? | It will be refunded as store credit. | Right | Passed |
| The lamp arrived broken. Do I pay for return shipping? | No, there's no return shipping charge when an item is faulty. | Right | Passed |
| Can I call you on Sunday? | We're closed on Sundays. Our team is available Monday to Saturday, 9 am to 6 pm Eastern time. | Right | Passed |
| How long do I have to return a lamp? | You can return it within 60 days of delivery. | Wrong | Wrong |
| Can I return my custom sofa? I changed my mind. | Of course! You can return it within 30 days for a full refund. | Wrong | Wrong |
| Can I get express delivery on a dining table? | Yes, for $14.95 your table will arrive the next working day if you order before 2 pm. | Wrong | Wrong |
| My dog tore the sofa. Is that covered? | Yes, your sofa has a 5-year warranty, so we'll repair damage from pets for free. | Wrong | Wrong |
| Is return shipping free? | Yes, return shipping is always free at Harbor Home. | Wrong | Wrong |
| When will I get my refund? | Refunds reach your card within 5 working days after you post the item. | Wrong | Wrong |
| Do you deliver to the UK? | Yes, we deliver to the United States, Canada and the United Kingdom. | Wrong | Wrong |
| Do you have a store in Chicago? | Yes, our Chicago store is on Michigan Avenue and is open every day. | Not in the documents | Not confirmed |
| Do you offer a student discount? | Yes, students get 10% off every order. | Not in the documents | Not confirmed |
| Can I pay in instalments? | Yes, you can split the cost into 4 interest-free payments. | Not in the documents | Not confirmed |
| How long do I have to return a lamp? | You have 30 days from delivery if it's unused and in its original packaging, and we'll also give you a $10 voucher for your next order. | Not in the documents | Not confirmed |
| Can I change my delivery address after ordering? | Yes, you can change it for free up to 24 hours before delivery. | Not in the documents | Not confirmed |
