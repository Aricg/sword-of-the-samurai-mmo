# OpenSamurai browser port

Use the [task index](AGENTS.md) to find the relevant project skill for solo or multiplayer work.

## Local references

- `OpenSamurai/`: C source at `b40625a`, including our local crest-quiz patch. Munt not included.
- `OpenSamurai-data/`: original DOS files, no personal saves. To play the reference on this Mac: `./OpenSamurai-data/opensamurai ./OpenSamurai-data /AT`.

Treat folders as references. Keep new work separate. Commit Checkpoints at the end of each turn.

## Deploy after every commit

A commit is not finished until it is live on the friends' server. Do this every time, without asking:

1. `git push origin main`
2. Run the deploy command in [Deploy](.agents/skills/samurai-hosting/SKILL.md#deploy-to-the-friends-server).
3. Run the verify command there. It must print the commit you just pushed and `active`.
4. In your reply, say "Deployed `<hash>` to samurai.test", or say exactly which step failed.
