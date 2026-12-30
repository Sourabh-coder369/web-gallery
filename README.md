# Frame

With Node.js 22 or later, run `npm ci` followed by `npm start` and open http://127.0.0.1. The server listens on 127.0.0.1:80 by default. Set `PORT=3000` in `.env` to use http://127.0.0.1:3000 instead. Choose or drop JPEG, PNG, WebP or GIF images up to 10 MB each. Click a gallery image to preview or download it.

## Access from EC2

For an SSH tunnel, forward laptop port 3000 to `127.0.0.1:80` on EC2 and open http://localhost:3000.

For direct HTTP access, set `HOST=0.0.0.0` and `PUBLIC_HOST` to the instance's public IP or DNS name in `.env`. Use only the hostname or IP, without a scheme or port. Allow TCP port 80 from your IP in the EC2 security group. Anyone who can reach the gallery can view and upload images.

On Linux, if port 80 requires elevated privileges, grant the service permission to bind low ports (for example, `AmbientCapabilities=CAP_NET_BIND_SERVICE` in a systemd service) and run the app as a regular user.

## Connect Amazon S3

1. Use a private S3 bucket with a DNS-compatible name without dots. Keep public access blocked.
2. Attach an IAM role to the EC2 instance with `s3:ListBucket` on the bucket for the exact prefix `images/` and `s3:GetObject` and `s3:PutObject` on its `images/*` objects.
3. Add `S3_BUCKET` and `AWS_REGION` to the project's existing `.env` using the bucket name and region from S3. Keep the existing host settings. The AWS SDK automatically retrieves and refreshes temporary credentials from the EC2 role when no higher-priority credentials are configured. Remove any AWS access keys and session token from the environment and `.env` to use the role.
4. Run `npm ci` and restart the server. For the `web-gallery` service, run `sudo systemctl restart web-gallery`. Refresh the page, upload an image and check the bucket's `images/` prefix. The header should show **Amazon S3**.

With `S3_BUCKET` unset, the header shows **Local storage** and files are saved in `uploads/`. The gallery reads the active storage location. Local images can be uploaded again after switching to S3.

## Store image metadata in DynamoDB

1. Create `GalleryImages` in the same region as the bucket, with String partition key `gallery` and String sort key `id`. Grant the EC2 role `dynamodb:PutItem` and `dynamodb:Query` on this table.
2. Add `DYNAMODB_TABLE=GalleryImages` to the existing EC2 `.env` and run `npm ci`.
3. Stop the gallery before importing so uploads cannot arrive during the switch. Run `npm run import:metadata` before starting the updated server. This saves one record per gallery image under `gallery=main` using the existing S3 keys. Repeating the import replaces records with the same keys.
4. Start the gallery and check `GET /api/images`. Upload an image and confirm its record appears in the table. Image files remain in S3. Without `DYNAMODB_TABLE`, the gallery lists images directly from S3.

If a metadata write fails after the image is saved to S3, the upload returns an error. Run `npm run import:metadata` again to recover the missing record.

## Queue JPEG conversions

1. Set up the Lambda SQS trigger and grant the EC2 role `sqs:SendMessage` on the queue.
2. Keep the S3 and DynamoDB settings in `.env` and set `SQS_QUEUE_URL` to the queue URL from the SQS console. Run `npm ci` and restart the gallery.
3. Upload an image. After saving the original in S3 and metadata in DynamoDB, the server sends `{"id":"<image ID>"}` to SQS. HTTP 201 confirms the queue accepted the message. Check the DynamoDB record for `conversionStatus=ready` and the JPEG under `jpg/` in S3.

If the server cannot confirm the queue send, it returns HTTP 503 with the saved image ID. Check the record and resend the message with that ID if conversion is missing. Leave `SQS_QUEUE_URL` unset to disable conversion jobs.
