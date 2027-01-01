import { Pic } from './bits'

export function Story() {
  return (
    <section className="story">
      <Pic photo={{ src: 'group', alt: 'The first batch: puzzles, wooden toys, building blocks and markers laid out together' }} sizes="(min-width: 900px) 620px, 100vw" />
      <div>
        <h2>Meet Pili Play PH! 🧩</h2>
        <p>In Filipino, <em>pili</em> means “choose.” We pick toys that leave room for children to decide what happens next. Today’s blocks might become a little house. Tomorrow, a fruit stand.</p>
        <p>Learning can look like fitting a puzzle piece, spelling a first word or counting out enough pretend fruit for everyone at the table. 💛</p><p>The three colorful shapes in our logo come from the blocks and puzzles in our first collection.</p><p><strong>Little hands. Big ideas.</strong><br/><small>4:13 · 60:22 · 9:23</small></p>
      </div>
    </section>
  )
}
