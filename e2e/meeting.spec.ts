import { expect, test, type Browser, type Page } from '@playwright/test';

async function openPerson(browser: Browser, problems: string[]) {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) problems.push(message.text());
  });
  return page;
}

async function hostMeeting(page: Page, title: string) {
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Asha');
  await page.getByLabel('Email').fill(`asha-${Date.now()}-${Math.random()}@example.com`);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Start a meeting').fill(title);
  await page.getByRole('button', { name: 'New meeting' }).click();
  await enter(page);
  return page.url();
}

async function enter(page: Page, name?: string) {
  if (name) await page.getByPlaceholder('Your name').fill(name);
  await page.getByRole('button', { name: 'Join meeting' }).click();
  await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();
}

const playingVideos = (page: Page) =>
  page.locator('video').evaluateAll((all) => all.filter((v) => (v as HTMLVideoElement).videoWidth > 0 && (v as HTMLVideoElement).currentTime > 0).length);

test('two people meet, chat, and the host manages the call', async ({ browser }) => {
  const problems: string[] = [];
  const host = await openPerson(browser, problems);
  const link = await hostMeeting(host, 'Design review');
  const guest = await openPerson(browser, problems);
  await guest.goto(link);
  await enter(guest, 'Ben');

  await test.step('each sees both videos', async () => {
    await expect.poll(() => playingVideos(host)).toBe(2);
    await expect.poll(() => playingVideos(guest)).toBe(2);
  });

  await test.step('chat works both ways and shows each message once', async () => {
    await host.getByRole('button', { name: 'Chat' }).click();
    await host.getByLabel('Message').fill('Hello Ben');
    await host.getByRole('button', { name: 'Send' }).click();
    await guest.getByRole('button', { name: 'Chat, 1 unread' }).click();
    await expect(guest.getByText('Hello Ben')).toHaveCount(1);
    await guest.getByLabel('Message').fill('Hi Asha');
    await guest.keyboard.press('Enter');
    await expect(host.getByText('Hi Asha')).toHaveCount(1);
    await expect(host.getByText('Hello Ben')).toHaveCount(1);
  });

  await test.step('a late joiner sees earlier messages', async () => {
    const late = await openPerson(browser, problems);
    await late.goto(link);
    await enter(late, 'Cy');
    await late.getByRole('button', { name: /^Chat/ }).click();
    await expect(late.getByText('Hi Asha')).toBeVisible();
    await late.getByRole('button', { name: 'Leave' }).click();
    await expect(late.getByText('You left the meeting')).toBeVisible();
  });

  await test.step('only the host gets host controls', async () => {
    await guest.getByRole('button', { name: /^People/ }).click();
    await expect(guest.getByText('Asha', { exact: false }).first()).toBeVisible();
    await expect(guest.getByRole('button', { name: /^(Mute|Remove|End)/ })).toHaveCount(0);
  });

  await test.step('host mutes the guest', async () => {
    await host.getByRole('button', { name: /^People/ }).click();
    await host.getByRole('button', { name: 'Mute Ben' }).click();
    await expect(guest.getByRole('button', { name: 'Microphone' })).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('background blur keeps the camera running', async () => {
    await host.getByRole('button', { name: 'Background', exact: true }).click();
    await host.getByRole('button', { name: 'Light blur' }).click();
    await host.waitForTimeout(3000);
    await expect(host.getByRole('button', { name: 'Light blur' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => playingVideos(guest)).toBe(2);
    // Without a graphics card, blur slows the test browser to a crawl.
    await host.getByRole('button', { name: 'None' }).click();
  });

  await test.step('host removes the guest', async () => {
    await host.getByRole('button', { name: /^People/ }).click();
    await host.getByRole('button', { name: 'Remove Ben' }).click();
    await host.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(guest.getByText('The host removed you')).toBeVisible();
  });

  await test.step('the removed guest can only return if the host agrees', async () => {
    const askToJoin = async () => {
      await guest.goto(link);
      await guest.getByPlaceholder('Your name').fill('Ben again');
      await guest.getByRole('button', { name: 'Join meeting' }).click();
      await expect(guest.getByText('Waiting for the host')).toBeVisible();
    };
    await askToJoin();
    await host.getByRole('button', { name: 'Decline' }).click();
    await expect(guest.getByText('The host didn’t let you in')).toBeVisible();
    await askToJoin();
    await host.getByRole('button', { name: 'Close panel' }).click();
    await expect(host.getByText('Ben again wants to join')).toBeVisible();
    await host.getByRole('button', { name: 'Let in' }).click();
    await expect(guest.getByRole('button', { name: 'Leave' })).toBeVisible();
    await expect.poll(() => playingVideos(guest)).toBe(2);
  });

  await test.step('host ends the meeting; the link closes and attendance is recorded', async () => {
    await host.getByRole('button', { name: /^End/ }).click();
    await host.getByRole('button', { name: 'End meeting' }).click();
    await expect(host.getByText('The host ended this meeting')).toBeVisible();
    await guest.goto(link);
    await expect(guest.getByText('This meeting has ended')).toBeVisible();
    await expect(async () => {
      await host.goto(link.replace('/m/', '/meetings/'));
      await expect(host.getByRole('row')).toHaveCount(5, { timeout: 2000 });
      await expect(host.getByText('In the call')).toHaveCount(0, { timeout: 500 });
    }).toPass();
  });

  expect(problems).toEqual([]);
});

test('closing the tab still records when someone left', async ({ browser }) => {
  const host = await openPerson(browser, []);
  const link = await hostMeeting(host, 'Tab close');
  const guest = await openPerson(browser, []);
  await guest.goto(link);
  await enter(guest, 'Ben');
  await expect.poll(() => playingVideos(host)).toBe(2);
  await guest.context().close();
  const details = await host.context().newPage();
  await expect(async () => {
    await details.goto(link.replace('/m/', '/meetings/'));
    await expect(details.getByRole('row', { name: /Ben/ })).not.toContainText('In the call', { timeout: 1000 });
  }).toPass({ timeout: 40_000 });
});

test('works on a phone-sized screen', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 667 } })).newPage();
  await hostMeeting(page, 'Phone');
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: /^End/ })).toBeInViewport();
  await page.goto('/');
  await expect(page.getByText('Phone')).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('Back, refresh and closing the tab ask before ending the call', async ({ browser }) => {
  const host = await openPerson(browser, []);
  const link = await hostMeeting(host, 'Back button');
  const guest = await openPerson(browser, []);
  await guest.goto(link);
  await enter(guest, 'Ben');
  await expect.poll(() => playingVideos(host)).toBe(2);
  const question = (page: Page) => page.getByRole('dialog', { name: 'Leave the meeting?' });

  for (const page of [host, guest]) {
    for (let press = 0; press < 2; press++) {
      await page.evaluate(() => history.back());
      await expect(question(page)).toBeVisible();
      await page.getByRole('button', { name: 'Stay' }).click();
      await expect(question(page)).toBeHidden();
    }
    await expect.poll(() => playingVideos(page)).toBe(2);
  }

  await test.step('cancelling a refresh keeps the call going', async () => {
    const asked = guest.waitForEvent('dialog');
    void guest.evaluate(() => location.reload()).catch(() => {});
    const dialog = await asked;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
    await guest.waitForTimeout(1500);
    await expect.poll(() => playingVideos(guest)).toBe(2);
    await expect(host.getByRole('button', { name: 'People, 2' })).toBeVisible();
  });

  await test.step('choosing to leave leaves, and Back then works normally', async () => {
    await host.evaluate(() => history.back());
    await host.getByRole('button', { name: 'Leave meeting' }).click();
    await expect(host.getByText('You left the meeting')).toBeVisible();
    await expect(guest.getByRole('button', { name: 'People, 1' })).toBeVisible();
    await host.goBack();
    await expect(host.getByText('My meetings')).toBeVisible();
  });
});

test('joining with the spoken code, from a second device in the same room', async ({ browser }) => {
  const host = await openPerson(browser, []);
  const link = await hostMeeting(host, 'Same room');
  const code = link.split('/m/')[1]!;
  await expect(host.getByRole('button', { name: `Copy meeting code ${code}` })).toBeVisible();

  const second = await openPerson(browser, []);
  await second.goto('/');
  await second.getByLabel('Meeting code or link').fill(code.replaceAll('-', '').toUpperCase());
  await second.getByRole('button', { name: 'Join', exact: true }).click();
  await second.getByLabel('Another device in this room is in the call').check();
  await enter(second, 'My phone');
  await expect.poll(() => playingVideos(host)).toBe(2);
  await expect(second.getByRole('button', { name: 'Microphone' })).toHaveAttribute('aria-pressed', 'false');

  /** Loudest sound arriving from others over two seconds; the test microphone beeps every second. */
  const loudness = () => second.evaluate(async () => {
    const context = new AudioContext();
    const meters = [...document.querySelectorAll('audio')].filter((a) => a.srcObject && a.volume > 0).map((a) => {
      const meter = context.createAnalyser();
      context.createMediaStreamSource(a.srcObject as MediaStream).connect(meter);
      return meter;
    });
    let loudest = 0;
    const samples = new Float32Array(2048);
    for (const until = Date.now() + 2000; Date.now() < until; await new Promise((done) => setTimeout(done, 30))) {
      for (const meter of meters) {
        meter.getFloatTimeDomainData(samples);
        loudest = Math.max(loudest, ...samples.map(Math.abs));
      }
    }
    await context.close();
    return loudest;
  });
  const sound = second.getByRole('button', { name: 'Meeting sound' });
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  expect(await loudness()).toBeLessThan(0.01);
  await sound.click();
  await expect.poll(loudness).toBeGreaterThan(0.05);
  await sound.click();
  await expect.poll(loudness).toBeLessThan(0.01);
});
