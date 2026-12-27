# Frame

Run `npm start` with Node.js 22 or later and open http://127.0.0.1:3000. The server listens on this computer only. Choose or drop JPEG, PNG, WebP or GIF images up to 10 MB each. Click a gallery image to preview or download it.

## Connect Amazon S3

1. Use a private S3 bucket with a DNS-compatible name without dots. Keep public access blocked.
2. Grant the app's AWS identity `s3:ListBucket` on the bucket and `s3:GetObject` and `s3:PutObject` on its `images/*` objects.
3. Copy `.env.example` to `.env` in the project directory. Fill in the bucket name, its region, and the AWS credentials. Include `AWS_SESSION_TOKEN` for temporary credentials. Keep this file private.
4. Restart the server and refresh the page. The header should show **Amazon S3**. Upload an image and check the bucket's `images/` prefix.

With no AWS settings, the header shows **Local storage** and files are saved in `uploads/`. The gallery reads the active storage location. Local images can be uploaded again after switching to S3.
