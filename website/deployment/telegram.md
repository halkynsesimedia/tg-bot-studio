## Connect a bot and confirm polling

1. In Telegram, open [BotFather](https://t.me/BotFather), run `/newbot` and save the issued token securely. Use a test bot for staging.
2. Sign in to the Studio dashboard and select **Add bot**. Enter a display name and the BotFather token. Check the bot's runtime status and open [Bot diagnostics](#screen/diagnostics).
3. From Telegram, start the bot in a private chat and test a real command or quick reply. Add it to a group or channel only after the private test, then grant the permissions needed by the features you enable.
4. Allow outbound HTTPS to the Telegram Bot API or connectivity to your configured local server. Studio receives updates through long polling. Public ingress is for the dashboard, Mini Apps and integrations that call Studio's own HTTP endpoints.

Telegram allows one active `getUpdates` consumer per token. For a `409 Conflict`, stop other deployments, scripts or test runners using the same token. If the bot was previously used with a Telegram webhook, inspect `getWebhookInfo` and remove the old webhook using `deleteWebhook` when you are ready to transfer it to polling. Preserve queued updates unless you deliberately want to discard them. Studio's inbound integration webhooks are configured independently. [Telegram update delivery](https://core.telegram.org/bots/api#getting-updates)

For group features that need ordinary messages, check BotFather privacy settings and the bot's actual permissions in the chat. Test a regular member's interaction as well as an administrator's. [Telegram bot FAQ](https://core.telegram.org/bots/faq#what-messages-will-my-bot-get)

## Approve and test a destination

1. In [Chat Connections](#modules/connections) choose **Find my groups** after the bot receives an update. Check the numeric ID in **Awaiting approval**, then approve the correct chat. Refreshing the directory leaves pending chats pending. Automatic approval affects only new discoveries.
2. For [group moderation](#modules/group-moderation), check both the issuing administrator and the bot have the necessary rights. Give the bot Delete Messages for filters and Restrict Members for bans, mutes and [Night mode](#modules/night-mode). Test ordinary member traffic in a dedicated group.
3. For a channel, grant posting rights. In [Channel Post Scheduler](#modules/scheduler), use **Approve and select** for a pending channel or connect by public username or numeric ID. Manual lookup requires a running bot. Closing the draft leaves the approved connection in place.
4. If you use the single-supergroup restriction, verify the selected chat before testing group workflows. The Studio connection list and Telegram membership are separate.

5. In [Telegram tools](#screen/telegram-tools), verify the chat name, numeric ID and bot role. Use a dedicated test chat for real delivery. Recent previews clear on bot restart. Telegram can reject operations due to privacy, time limits, rights or message ownership.
6. Apply migrations before starting the updated scheduler. Advanced posts use the same queue and retained uploads. Cancel unwanted pending deliveries before restarting. A due post waits for its bot to run. Verify uncertain deliveries in Telegram before creating another copy.

## Publish a Mini App

1. Confirm the public HTTPS URL loads a trusted certificate and `/api/health` responds from outside your network.
2. Set `APP_URL` to that origin. In [Mini App Studio](#modules/mini-apps), configure a template, slug and active status. Publish with the running bot. Studio updates the chat menu button to `https://studio.example.com/tma/your-slug`.
3. Open the menu from the bot's private Telegram chat to validate the signed launch data. Test the feature the app actually uses, such as form submission, a member profile or checkout.
4. After a domain change, republish and update any BotFather Mini App URLs, direct links and external integrations that still reference the old hostname.

## Set up private operator access

Create a separate operator bot in BotFather and keep its token out of the managed bot fleet. Configure `ADMIN_CLIENT_BOT_TOKEN`, `ADMIN_CLIENT_USER_IDS` and the HTTPS `APP_URL`, then redeploy. In an allowed account's private chat with the operator bot, send `/start` and open the dashboard. Confirm a user outside the configured list cannot open an operator session. [Operator access](#guide/access)

## Run a Local Bot API server for larger media

The hosted Bot API used by default limits Studio's outgoing files to 50 MB. Studio accepts files or attachment albums up to 512 MiB. To send larger files, run the official [Telegram Bot API server](https://github.com/tdlib/telegram-bot-api) in `--local` mode. The server needs a Telegram API ID and hash. Keep its HTTP interface on a private network and avoid passing bot tokens in shared logs or command history.

1. Configure the local API server and give it durable writable storage. Check that the Studio host or Docker network can reach it. Use the actual service name and port.
2. For an existing bot, plan a maintenance window. Stop Studio and follow Telegram's [logOut migration procedure](https://core.telegram.org/bots/api#logout) before moving that bot from the hosted API. Telegram documents a cooldown for logging back into the hosted API after logging out.
3. Set the runtime variables below. This changes the API root for the Studio instance. Plan for every managed bot that uses it.
4. If the Local Bot API returns absolute download paths, give both services the same path to the files. Mount that directory read-only in Studio and give the Studio user read access. If it returns relative paths, Studio can fetch the files over HTTP from the configured API root.
5. Start Studio, confirm the bots connect, and test both receiving and sending a file. When migrating the other way, follow Telegram's [local server instructions](https://core.telegram.org/bots/api#using-a-local-bot-api-server).

```dotenv
TELEGRAM_BOT_API_ROOT=http://telegram-bot-api:8081
TELEGRAM_BOT_API_FILES_DIR=/var/lib/telegram-bot-api
```

Example override when the Local Bot API stores files in an existing Docker volume called `telegram_bot_api_data`. Attach Studio to the API service's network if the containers are in separate projects.

```yaml
services:
  studio:
    volumes:
      - telegram_files:/var/lib/telegram-bot-api:ro

volumes:
  telegram_files:
    external: true
    name: telegram_bot_api_data
```
