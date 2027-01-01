import storyPhoto from './meet-pili-play.webp'

export function Story() {
  return (
    <section className="story">
      <img src={storyPhoto} width={2048} height={1366} loading="lazy" decoding="async" alt="Pili Play PH toys including wooden puzzles, building blocks, a xylophone and acrylic markers" />
      <div>
        <h2>Meet Pili Play PH! 🧩</h2>
        <p>In Filipino, <em>pili</em> means “choose.” We pick toys that leave room for children to decide what happens next. Today’s blocks might become a little house. Tomorrow, a fruit stand.</p>
        <p>Learning can look like fitting a puzzle piece, spelling a first word or counting out enough pretend fruit for everyone at the table. 💛</p><p>The three colorful shapes in our logo come from the blocks and puzzles in our first collection.</p><p><strong>Little hands. Big ideas.</strong><br/><small>4:13 · 60:22 · 9:23</small></p>
      </div>
    </section>
  )
}
