'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import Link from 'next/link';
import { useAuth } from '@/firebase';
import { sendPasswordResetEmail } from 'firebase/auth';
import { useToast } from '@/hooks/use-toast';
import { useState } from 'react';
import { Loader2, ArrowLeft, MailCheck } from 'lucide-react';

const formSchema = z.object({
  email: z.string().email({ message: 'Please enter a valid email.' }),
});

export default function ResetPasswordPage() {
  const auth = useAuth();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '' },
  });

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsLoading(true);
    try {
      await sendPasswordResetEmail(auth, values.email);
      setSent(true);
    } catch (error: any) {
      // Don't reveal whether the email exists — show a generic success either way.
      // But surface config/network errors.
      const code = error?.code as string | undefined;
      if (code === 'auth/too-many-requests') {
        toast({
          variant: 'destructive',
          title: 'Too many requests',
          description: 'Please wait a few minutes before trying again.',
        });
      } else if (code === 'auth/user-not-found' || code === 'auth/invalid-email') {
        // Show success anyway — don't expose whether the account exists.
        setSent(true);
      } else {
        toast({
          variant: 'destructive',
          title: 'Something went wrong',
          description: error.message || 'Please try again.',
        });
      }
    } finally {
      setIsLoading(false);
    }
  }

  if (sent) {
    return (
      <Card className="w-full max-w-sm bg-card/10 backdrop-blur-sm border-white/20">
        <CardHeader className="text-white text-center">
          <div className="flex justify-center mb-2">
            <MailCheck className="h-10 w-10 text-green-400" />
          </div>
          <CardTitle className="text-2xl">Check your email</CardTitle>
          <CardDescription className="text-white/90">
            If an account exists for <span className="font-medium text-white">{form.getValues('email')}</span>, a password reset link has been sent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-white/60 text-center mb-4">
            Didn&apos;t receive it? Check your spam folder or try again.
          </p>
          <Button
            variant="outline"
            className="w-full bg-white/10 border-white/30 text-white hover:bg-white/20"
            onClick={() => { setSent(false); form.reset(); }}
          >
            Try a different email
          </Button>
          <div className="mt-3 text-center">
            <Link href="/login" className="text-sm text-white/70 hover:text-white flex items-center justify-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to login
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-sm bg-card/10 backdrop-blur-sm border-white/20">
      <CardHeader className="text-white">
        <CardTitle className="text-2xl">Reset password</CardTitle>
        <CardDescription className="text-white/90">
          Enter your email and we&apos;ll send you a reset link.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-white/90">Email</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="m@example.com"
                      {...field}
                      className="bg-white/10 border-white/30 text-white placeholder:text-white/75 focus:border-primary"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send reset link
            </Button>
          </form>
        </Form>
        <div className="mt-4 text-center">
          <Link href="/login" className="text-sm text-white/70 hover:text-white flex items-center justify-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to login
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
