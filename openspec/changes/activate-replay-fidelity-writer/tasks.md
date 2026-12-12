## 1. Writer port

- [x] 1.1 Re-audit every GameCreated producer on current main and stamp only creation builders.
- [x] 1.2 Record red tests on origin/main for new-producer stamps, release-rule immutability, the order-independent stored-log gate and the reader-maximum caller scan.
- [x] 1.3 Verify retained stamps through storage, recovery, adoption and mirror paths, and keep the historical recording byte-identical.
- [x] 1.4 Capture exact encoder inputs and prove each re-pinned lock by stamp removal; nothing else moves.
- [x] 1.5 Kill the ported mutants plus recovery-restamp and unstamped-producer mutants, restoring bytes by digest.
- [x] 1.6 Record the mixed-version behaviour per path and the release-notes requirement.
