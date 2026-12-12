export interface Testimonial {
  quote: string
  name: string
  // Only what the customer gave us; left out when the submission has no title.
  title?: string
}

// Verbatim from the website's testimonials (web repo, _data/testimonials.yml),
// chosen because each one praises a paid feature or a paid connection, or
// says what upgrading was worth. Left out: praise for free features, generic
// praise, and "to support the project" reasons. Trimmed only at sentence
// boundaries, never spliced. Add more by copying real entries; don't
// paraphrase or invent titles.
export const TESTIMONIALS: Testimonial[] = [
  {
    // Enterprise connectivity (Entra ID)
    quote: 'I am in the process of migrating my entire team away from SQL Server authentication and user/pass for pg to now use Entra SSO.',
    name: 'Austin Wilcox',
  },
  {
    // Paid connection (MongoDB)
    quote: 'I had been using the free version of Beekeeper studio for a while, but when I needed to work with some MongoDB databases I upgraded to the paid version. And honestly, I was up and running in no time.',
    name: 'Neal',
  },
  {
    // Export
    quote: 'Beekeeper has been essential in helping us generate and download extensive custom reports for our largest clients — often involving millions of transactions and records.',
    name: 'Sara M',
    title: 'Customer Support Manager, Perkville Inc',
  },
  {
    // SQL AI shell
    quote: 'I just paid for a license, and this software is amazing. I just tried the AI Shell just now, and the amount of tech built into a SQL client is just amazing!',
    name: 'Aaron Olin',
    title: 'Senior Full-Stack Engineer',
  },
  {
    // JSON sidebar
    quote: 'The new json view for a row of data is a simple but very, very useful feature. Well worth picking up a license for it.',
    name: 'Ryan Vaznis',
  },
  {
    // Cloud sync
    quote: 'I used to use dbeaver for free, so paying for a db manager was a new step for me. The feature that enticed me to upgrade was the "cloud" storage of my queries.',
    name: 'David Wylie',
    title: 'Director, Telemix Limited',
  },
  {
    // Cloud workspaces
    quote: 'I also appreciate the shared queries for workspaces in the ultimate edition - makes it quick and easy to stand up connections on a new computer.',
    name: 'Ben Hayden',
    title: 'CTO, Surton',
  },
]
