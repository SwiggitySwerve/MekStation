import { coopLaunchReadiness } from '../coopMissionLaunchAttempt';

it('lets three players deploy and refuses a fourth', () => {
  expect(coopLaunchReadiness(['deploy', 'deploy', 'deploy'])).toMatchObject({
    tooManyDeploy: false,
    canLaunch: true,
  });
  expect(
    coopLaunchReadiness(['deploy', 'deploy', 'deploy', 'deploy']),
  ).toMatchObject({ tooManyDeploy: true, canLaunch: false });
});
