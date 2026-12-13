// Labeled, color-coded revealed ballots: green Yes voters, red No
// voters, by name. Weighted bonuses are shown without ever naming
// the briber.
export function BallotRows({ vote }) {
  return (
    <>
      <div className="ballot-row">
        <span className="ballot-label yes">✓ Yes</span>
        {vote.yes.length
          ? vote.yes.map(name => <span key={name} className="ballot-chip yes">{name}</span>)
          : <span className="ballot-chip none">nobody</span>}
      </div>
      <div className="ballot-row">
        <span className="ballot-label no">✗ No</span>
        {vote.no.length
          ? vote.no.map(name => <span key={name} className="ballot-chip no">{name}</span>)
          : <span className="ballot-chip none">nobody</span>}
      </div>
    </>
  );
}

export function VoteResult({ g, vote, compact = false }) {
  if (!vote) return null;
  const outcome = vote.guardianSaved
    ? `${vote.target} was saved by a guardian angel`
    : vote.princeSurvived
      ? vote.targetPower === 'promisedprince'
        ? `${vote.target} survived as the ${g.roleName('promisedprince')}`
        : `${vote.target} survived as ${g.roleName('prince')}`
    : vote.passed ? `${vote.target} was voted out` : `${vote.target} survived the vote`;
  return (
    <div className={`vote-result${compact ? ' compact' : ''}`}>
      <p className="vote-result-title">
        Day {vote.day}: <strong>{outcome}</strong>
        <span className="vote-result-score">
          {vote.weightedYes} weighted yes of {vote.weightedTotal}
          {vote.ravenBonus ? ` (incl. +${vote.ravenBonus} Raven)` : ''}
          {vote.bribeBonus ? ' (incl. +2 bribed votes)' : ''}
        </span>
      </p>
      <BallotRows vote={vote} />
    </div>
  );
}
